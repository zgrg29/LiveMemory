# AI 分析可靠性与性能（v0.13.1 专项修复）

- 日期：2026-11-12
- 范围：付费 API 分析的超时/重试、分批、流式输出、进度与费用统计
- 结论性质：**代码已修改并有本地确定性测试**；真实付费 API 仍未验证（本机无 Key）。
- 前序调查：`docs/archive/AI_TIMEOUT_INVESTIGATION.md`（180 秒客户端超时 + 3 次原样重发）
- **历史文档**：本文描述 v0.13.1 专项；当前 schema 为 **16**，长期画像输出截断/观众级恢复见 `docs/AI_CONTRACT.md` §25 与 `docs/STATUS.md` §0.21。

---

## 1. 复用与改动边界

复用，不重写：

| 能力 | 复用方式 |
| --- | --- |
| 分析包协议 `livememory-analysis-v1` / 结果协议 1.3.0 | 完全沿用；单批 session 包格式不变 |
| `validateAnalysisImport()` + `importAnalysisResult()` | 所有流派生回答仍先本地组装，再走同一校验与事务导入 |
| `AnalysisState`（`runtime/ai-v13.json`） | 只增加响应模式与尝试统计；不含提示词/聊天/回答 |
| `ProviderRequestScheduler` | 保留按 `configId` 隔离的并发/429/退避；补充超时与取消计数 |
| 多 Provider Adapter | 保留 OpenAI Chat Completions 与 Anthropic Messages 两套协议 |
| 报告与长期画像读模型 | 未改 Schema；多批 session 复用既有 `final` 汇总读取路径 |
| UI 五步入口 | 不增加 Streaming/超时等普通用户设置；只增加可选 token 预算与超时输入 |

没有引入依赖、云服务、账号或遥测。数据库 Schema 仍为 **13**，结果 Schema 仍为 **1.3.0**。

---

## 2. 超时、取消与重试

### 2.1 错误分类

每次尝试（attempt）由 adapter 返回明确类别，不再把 `AbortError` 与 `TimeoutError` 合并：

| 类别 | 触发 | 自动重试 | 说明 |
| --- | --- | --- | --- |
| `canceled` | 用户暂停/取消/退出、外部 `AbortSignal` | **绝不** | 终态 `paused` / `canceled`，不记 Provider 失败 |
| `timeout` | 响应头超时、流式空闲超时、任务预算耗尽 | **默认绝不** | 请求已发出，Provider 可能仍在执行 |
| `network` | DNS/拒绝连接等连接阶段失败 | 最多 1 次 | 仅连接未建立的错误 |
| `rate_limit` | HTTP 429 | 最多 3 次尝试 | 遵守 `Retry-After`（含 0） |
| `server` | 5xx / 408 / 425 | 最多 3 次尝试 | 指数退避 + 50–100% 抖动 |
| `client` | 400/401/403/404/422 | 不重试 | 配置或请求错误 |
| `invalid_response` | 空内容、JSON body 无法解析、流式错误事件 | 不重试 | 重发不是修复 |
| `stream_interrupted` | 流在 finish 事件前结束/读中断 | 不重试 | 已产生的部分输出不导入 |
| `config` | 缺少 Key、未知协议 | 不重试 | 明确配置错误 |

核心策略在 `src/ai/runtime/attempt.mjs`。超时被明确标记为 `retryable:false`；只有连接阶段网络错误允许一次安全重试。

### 2.2 超时语义

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `timeoutMs` | 180,000 ms，UI 可设 10–600 秒 | 等待**响应头**的最长时间；流式开始后作为无进展上限基准 |
| 流式空闲超时 | 60,000 ms（不超过 `timeoutMs`） | 持续有 token 时不会因“总时长”被截断；停止输出 60 秒才失败 |
| 任务时间预算 | **无**（最终修订删除） | 不按总运行时长终止；只有单请求 `timeoutMs` 与流空闲超时；超时/限流/鉴权等进入可恢复 `needs_action` |

> 没有把 180 秒简单改成 600 秒。非流式只在“无响应头”阶段等待；流式按空闲计时，长回答可以持续推进。

### 2.3 重试与“不重复大请求”

- 超时、截断（`finish_reason=length`）、退化、流中断都不自动重发；
- 只有普通 Schema 校验失败才允许 **一次** repair 请求；
- 失败后 `resume` 只发未完成批次，已导入批次不会重发；
- 被拒绝的流式传输（400/404/415/422 且错误明确指向 stream）只回退一次到非流式，并把结果记入 `runtime/ai-v13.json`，后续任务直接使用已验证的非流式模式。

### 2.4 `runPool` 批次隔离

旧实现首个失败即 `poolController.abort()`，会掐断同批其他正在执行的请求。新实现：

1. 失败后停止**调度新批次**；
2. 已在执行的兄弟批次继续完成、继续逐批导入；
3. 全部 worker 结束后再抛出第一个错误；
4. 只有用户取消/暂停/退出才通过外部 signal 中止在途请求。

因此“一场失败导致其他已成功批次丢失/重复计费”的问题被移除。

---

## 3. 基于 token 的动态分批

### 3.1 单场分析（session）

- `createSessionAnalysisJob()` 先按消息序列化后的字节估算 token，再按 `batchInputTokens` 预算切分；
- 预算包含：system prompt、instructions、session_context、compact answer schema、消息本身；
- 默认 8,000 input tokens；UI/配置可设 2,000–32,000；模型上下文较小时自动缩小，并同步限制输出上限；
- 所有消息必须且只能出现在一个批次；单条超长消息单独成批，不丢弃；
- 多批任务需要 **一次 final aggregate** 才能 `complete`；
- 汇总只使用已校验的批结果，不含原始聊天；证据在汇总中必须是 `{"batch": n, "seq": m}`；
- 汇总失败时所有批次结果保留，可用同一 job 恢复；上下文不足以汇总时明确 `ANALYSIS_AGGREGATE_TOO_LARGE`，不伪造报告。

单批场景保持原有行为：`batchTotal=1`、`task_id=<session>-analysis`、无需汇总。

### 3.2 观众长期画像（memory）

- 仍按“同一观众只属于一个批次”分配，不跨批拆散；
- 预算内同时计入：发言摘录、现有记忆事实、允许证据 seq 列表、instructions/schema/contract 固定开销；
- 观众上限、摘录上限、批次上限继续生效；超预算的单位观众单独成批（不丢观众）；
- 每批仍独立校验、独立导入、独立恢复；一位观众失败不影响其他批次。

### 3.3 覆盖与汇总约束

- 消息覆盖：`ai_job_messages` 中每个 `(batch_index, seq)` 唯一；测试校验 420 条消息全量出现一次。
- 观众覆盖：`ai_job_memory_viewers` 中每位观众恰好一行；测试校验 8/8、30/30。
- 汇总去重：aggregate prompt 要求合并而不是拼接；最终话题只来自 final 结果，报告不再逐批拼接。
- 兼容：旧 1.0.0–1.2.0 结果、旧 `combined` 任务、既有报告仍可读；未迁移数据库。

### 3.4 新增/变更的包字段

`manifest.json` 增加可选 `batch_plan`（不是结果 Schema）：

```json
{
  "batch_plan": {
    "input_budget_tokens": 8000,
    "estimated_prompt_tokens": 6120,
    "batches_total": 5,
    "viewerOversized": false
  }
}
```

`batch_plan` 只用于诊断，不进入模型回答，也不参与结果校验。

---

## 4. 流式响应

### 4.1 自动选择，不暴露给普通用户

- 用户只选择 Provider / 区域 / Model ID；
- 默认优先 Streaming；
- Adapter 根据实际返回自动识别：
  - `text/event-stream` → 解析 SSE；
  - Provider 忽略 `stream` 返回 JSON → 按普通响应处理，并记录该配置为非流式；
  - Provider 明确拒绝 stream → 仅回退一次，记录后后续直接非流式；
- AI 中心不要求用户理解或手动选择 Streaming。

### 4.2 缓冲与校验

- 流式内容只在 adapter 内累积，完成后才返回给 runner；
- 未完成/中断的流不会调用 `importAnalysisResult()`，数据库不会出现半份结果；
- 完成后仍执行原有的 JSON 提取、本地组装、Schema 1.3.0、观众覆盖、证据归属、去重与事务导入；
- Provider 不返回 usage 时明确显示“用量未知”，不按 0 计费。

### 4.3 计时指标

每次尝试记录（状态与日志，不含正文）：

- 请求开始、响应头、首字节/首个 SSE 事件、最后一个字、结束；
- `timeToHeadersMs`、`timeToFirstByteMs`、`timeToFirstTokenMs`、`streamDurationMs`、`maxIdleMs`、总耗时；
- 是否收到响应头、是否收到模型输出；
- Provider 返回的 `finish_reason`、usage 是否存在。

### 4.4 多 Provider 兼容

| Provider/协议 | 流式 | 结构化输出 |
| --- | --- | --- |
| OpenAI Chat Completions | SSE `choices[].delta` | `response_format` 沿用 |
| Anthropic Messages | SSE `message_start` / `content_block_delta` / `message_delta` | prompt 约束（无 json_schema 参数） |
| OpenAI-compatible（含 DashScope/MiniMax/DeepSeek/OpenRouter/OpenCode/自定义） | 支持 SSE；`stream_options.include_usage` 仅对已知支持者发送 | 按配置能力选择 `json_schema` / `json_object` |

---

## 5. 用户体验

AI 分析中心新增/明确显示：

- 当前阶段（打包 / 单场批次 / 汇总 / 验证导入 / 画像批次）；
- 已完成批次 / 总批次（单场与画像分别显示）；
- 已处理观众 / 总观众（来自真实 `memoryCoverage`）；
- 当前请求运行时间（本地时钟，从服务端 `startedAt` 计）；
- 是否已收到模型输出（流式首 token 时更新）；
- 当前是否在重试及第几次尝试；
- 已完成结果是否已保存（单场报告、单场批次、画像批次）；
- 真实失败原因（稳定错误码 + 脱敏 detail）；
- 成功 / 失败 / 取消 / 超时 / 重试请求分别统计；
- 失败且无 usage 时显示“用量未知”。

预计剩余时间只在 **≥3 个成功批次样本** 且任务运行中显示；否则不显示，避免无依据 ETA。

真实浏览器验收（headless Edge + DevTools）截图：

- `docs/screenshots/ai-reliability-running-v0131-light.png`
- `docs/screenshots/ai-reliability-complete-v0131-light.png`
- `docs/screenshots/ai-reliability-complete-v0131-narrow.png`
- `docs/screenshots/ai-reliability-settings-v0131-light.png`

---

## 6. 请求与费用统计口径

| 字段 | 含义 |
| --- | --- |
| `attemptStats.total` | 本任务实际 HTTP 尝试次数（含重试） |
| `attemptStats.succeeded` | 收到成功响应的尝试 |
| `attemptStats.failed` | 非取消、非超时的失败尝试 |
| `attemptStats.canceled` | 用户取消/暂停导致的尝试 |
| `attemptStats.timedOut` | 超时尝试 |
| `attemptStats.retried` | 发生自动重试的尝试次数 |
| `attemptStats.usageUnknown` | 未返回 usage 的非成功尝试 |
| `requestStats` | 按 `configId`、按进程的调度器统计（并发、排队、429、p50/p95、模型耗时） |
| `usage` | 只累计 Provider 明确返回的 usage；无 usage 不写 0 |
| `estimatedCost` | 按已知价格与 token 估算，不是账单 |

能力检测请求仍不进入分析任务统计；它们记录在独立的 `ai_provider_tests` 审计表。

---

## 7. 确定性测试（不消耗真实 API）

新增：

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/ai-attempts.test.mjs` | 超时不重试、取消不重试、网络仅一次、429/5xx/4xx 策略、attempt 日志字段、任务预算 |
| `tests/unit/ai-stream.test.mjs` | SSE 解析、跨 chunk 重组、空闲超时、OpenAI/Anthropic 累积 |
| `tests/unit/ai-token-batching.test.mjs` | 预算自适应、消息/观众覆盖、超预算单观众隔离、批次上限显式失败 |
| `tests/integration/v14-session-batching.test.mjs` | 420 消息多批、全量覆盖、final aggregate、批次部分失败时兄弟批次保留、恢复不重发已完成批次 |
| `tests/integration/v14-streaming-timeout.test.mjs` | 流式成功/首 token 进度、流中断、180 秒式超时只 1 次、取消、流式回退、JSON 不完整只修一次、Anthropic 流、任务预算、429 计数、8 观众全覆盖 |

全量：**583 passed / 0 failed**（2026-11-12，`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`，约 96 秒）。

---

## 8. 仍未验证 / 边界

- **真实付费 API 生成仍阻塞**：本机没有可用的 Provider Key；不得用 Mock 结果声称真实验收。
- 真实 DashScope `qwen3.8-max` 174k token 大场未重跑；分批与汇总逻辑由 Mock 覆盖。
- 真实 EXE 未运行（UAC 限制）；未验证打包后的流式连接与代理。
- 部分 Provider 对 `stream_options.include_usage` 支持未知：本实现只对已知支持者发送，其他 Provider 的流式 usage 可能未知，界面会如实显示。
- 流式结构化输出兼容性因模型而异；不兼容时回退一次，绝不无限重发。
- 汇总请求本身可能因批次结果过多超过小上下文模型；此时明确失败并保留批次，不生成不完整“整场报告”。
- `batchInputTokens` 的估算基于 UTF-8 字节 / 3，不是精确 tokenizer；实际值记录在 `batch_plan.estimated_prompt_tokens` 与状态日志中。

---

## 9. v0.13.2：构建可验证与 24k 分批（2026-11-12）

真实事故确认：用户 14:17 启动的 EXE 是 87bec0c（不含本文件 §1–§8 的任何修复）；同时 8k 总预算在真实 889 消息包上只剩约 807 tokens 给聊天内容，规划出约 125 批。

### 9.1 构建标识

- `src/shared/build-info.mjs`：开发模式读 `.git/HEAD`，打包模式读 `build-info.json` + bootstrap 环境；`buildId = <commit7>.<sourceHash8>`。
- 构建：逐文件 SHA-256、commit、sourceHash（含 `scripts/sea-bootstrap.cjs`）、assetHash、builtAt；断言 `runner/adapters/batching/stream/attempt/scheduler/build-info` 存在；构建后检查 EXE 内 buildId 与模块名。
- 启动：bootstrap 复用缓存前校验全部 169 个文件；不一致 `app-root.stale` → 删除重解压；解压后校验；`build.identity` 日志、`startup.begin`、`launcher.start`、`--version`、设置页关于、`/api/health`、`/api/bootstrap`、`/api/status` 全部带 build。
- 旧缓存：hash 不同不会复用；同 hash 被污染会被逐文件校验发现。

### 9.2 预算模型

`planBatchBudget({totalInputTokens, overheadTokens, outputReserve, contextLength})`：

- `overheadTokens`：instructions + session_context + compact answer schema + wrapper（实测）。
- `contentTokens = max(1,000, total − overhead, 50% × total)`。
- 实际总输入 = overhead + content；可大于配置值，并标记 `overheadAdjusted`。
- 上下文：`total + outputReserve + 500 <= contextLength`；装不下报 `ANALYSIS_CONTEXT_TOO_SMALL`。
- 默认 `totalInputTokens=24,000`；`batchInputTokens` 仍可配 2,000–32,000。

真实 889 消息包（94,137 估算消息 tokens、7,193 overhead、8,000 output reserve）：

| 总预算 | 批次数 | 内容预算 | 最大单批 | 估算总输入 | 1.366 校准 |
| --- | --- | --- | --- | --- | --- |
| 8k | 24 | 4,000 | 11,192 | 266,769 | 364,406 |
| 16k | 11 | 8,807 | 15,997 | 173,260 | 236,673 |
| 24k | 6 | 16,807 | 23,949 | 137,295 | 187,545 |
| 32k | 4 | 24,807 | 31,988 | 122,909 | 167,894 |

每档覆盖 889/889；不再出现 125 批；也没有退回 135k 单请求（上限 32k）。

### 9.3 规模保护

- aggregate：输入硬上限 48k 且受 `contextLength` 约束；超过 `ANALYSIS_AGGREGATE_TOO_LARGE`，批次保留。
- repair：保留原批 prompt 与错误，只截断上次回答（2k–12k 字符）；估算超限 `ANALYSIS_REPAIR_TOO_LARGE`，不发送。
- 单观众：可独占一批，但 `overhead + excerpt + memory > 48k` 时 `ANALYSIS_MEMORY_VIEWER_TOO_LARGE`，不丢观众。
- 单条消息本身超内容预算时独占一批（不可拆分），日志可见。

### 9.4 输出/思考模式（官方文档）

- 阿里云文档（2026-11-10）：Qwen 的 `max_tokens` 只限制**回答**；思考在 `reasoning_content`，单独计费；`qwen3.8-max` 默认 `reasoning_effort=xhigh`、`thinking_budget=131072`。
- 这解释了 18,684 output 与历史单请求 9,936/12,734 都大于 `max_tokens=8000`：8k 不是总输出上限。
- DashScope 请求增加 `max_completion_tokens = 回答 + 16,000`（session 24k / memory 22k），不关闭思考；其他 Provider 不发送。
- attempt 日志新增 `requestBytes`、`estimatedInputTokens`、`maxTokens`、`maxCompletionTokens`、`reasoningChars`、`reasoningTokens`；流式只统计思考字符数，不保存思考内容。
- 124 位观众的长篇覆盖由 memory 批次保证（每位恰好一条）；session 的 `viewer_profiles` 是可选批内高亮，不承诺完整覆盖。

### 9.5 验证

- 596 passed / 0 failed（约 94 秒）。
- EXE v0.13.2：`buildId 89bf47ac620e`，asInvoker 副本实际启动并返回同一 build；第二次启动 `filesVerified=169`。
- **未验证**：真实付费 API 的 `max_completion_tokens` 接受度、思考模式实际行为、24k/6 批真实回放、真实 UAC 双击。

---

## 10. v0.13.2-r3：任务完成优先（2026-11-12 最终修订）

### 10.1 真实触发路径

- 15:35:58 启动；15:48:40 第 7 批完成并发出 final aggregate；15:55:58 aggregate 在 `elapsedMs=435,770` 时 `PROVIDER_TIMEOUT`；20:00 任务 `ANALYSIS_TASK_TIMEOUT`。
- 不是“预算阻止汇总启动”：汇总已经启动。原因是 `requestOnce` 把 `maxTotalMs` 设为剩余任务预算（约 438 秒），在途流式 aggregate 被任务预算中止。
- 7/7 批次已保存；只有汇总丢失。

### 10.2 最终语义

- **删除任务时间预算**：`createTaskBudget`、`taskTimeoutMs`、soft/hard deadline、`maxTotalMs`、按剩余时间缩短请求全部移除。任务可以运行几分钟、几十分钟或更久。
- **删除费用预算**：预算输入/校验/确认、累计费用停止、价格未知阻止分析、免费/付费模型分类全部移除。价格只用于可选展示。
- **请求级技术限制保留**：首响应 `timeoutMs`（默认 180 秒）、60 秒流空闲、单批输入 32k、单观众 48k、模型上下文。
- **错误可恢复**：超时/401/402/403/404/429/5xx/网络 → `needs_action`，保留已完成批次，`canResume=true`；用户修复配置或稍后可继续，只发未完成批次。已发送超时不会自动重发，提示可能重复计费。
- **取消**：用户取消立即 abort，状态 `canceled`，保留已完成结果。
- **规模**：删除总批次/总消息/总观众拒绝；按 Token 自动拆分。1,000,000 消息 / 200,000 观众仅作为极端内存保护，2000+ 批不触发人为上限。
- **进度**：`taskElapsedMs`、阶段、批次、`waitingAggregate`、`pending*Batches`、ETA；ETA 不用于超时。UI 移除预算/费用确认/免费付费提示。

### 10.3 验证

- 603 passed / 0 failed。
- `v14-task-budget`：20/60 分钟后仍完成；timeout → needs_action + 汇总-only resume。
- `v14-pricing-optional`：空价格正常分析且无成本；完整价格计算成本；部分价格不计算。
- 2500 观众规划无总批次上限；429/网络/取消/恢复既有测试通过。
- 未验证：真实付费 API 长任务；本机只做 Mock/注入时钟。

## 11. v0.13.2 RC0 P0-1：定向补答回归（2026-11-14）

- 旧实现：首答漏观众时，定向补答只含缺失 ref，却按全量 refs 校验 → `MEMORY_VIEWER_UPDATE_MISSING` 整批失败；`mergeMemorySupplement()` 无调用者；首答合法观众被丢弃。
- 现行：补答按缺失子集校验 + 合并首答后全量校验；补答失败时保留首答中逐观众合法的结果，只把仍缺失观众标 `failed`；补答提示词附带缺失观众摘录。
- 新增 10 个集成回归（含补答仍缺、错误观众、跨观众证据、重复事实、非法 JSON、空+length、重启、并发）。
- 全量 **708 passed / 0 failed**（2026-11-14，186,397 ms）。
- 仍未验证：真实付费 Provider 的补答质量、真实生产任务 Resume、真实 UAC/浏览器点击。

## 12. RC0-AI-EFFICIENCY：用量归因与重复输入（2026-11-14）

完整报告：`docs/archive/AI_TOKEN_EFFICIENCY.md`。

### 12.1 归因（不改变请求行为）

- 每次尝试都写一行 `ai.request.attempt`，包含 job/kind/batch/attempt/model、input/output/
  reasoning/cached token、`usageSource`、`requestBytes`、`estimatedInputTokens`、`finishReason`、
  耗时与重试标记；不含正文与 Key。
- `ai_jobs.usage_json` 新增 `reasoningTokens`、`cachedInputTokens`、`cacheWriteInputTokens`、
  `attempts`、`unknownUsageAttempts`、`usageReported`；`requests` 仍是「带 usage 的响应数」。
- **无 usage 的成功响应**与**失败的尝试**都计一次 attempt，token 保持 `null`；取消不计。
  旧行为会让这类请求既不出现在 `usage.requests` 也不出现在 `usageUnknownAttempts`。
- Provider 能力测试（4–5 次真实请求）与翻译失败/重试尝试也累计 usage；前者写入
  `lastTestStatus.usage` 并在设置页显示。
- `GET /api/ai/analyze/status` 新增 `efficiency`（`tokenSource`、`attempts`、reasoning/cached、
  `retryTokens`/`retryShare`、每百观众/每百事实 Token、`cost`、`costPer100Viewers`）。

### 12.2 减少重复输入（有实测证据）

- Schema 在 `response_format` 与提示词里各发一份 → 已校验 structured outputs 时只留
  `response_format` 那一份；其他 Provider 仍发文本 Schema。
- 画像提示词把同一份输出示例发两次 → 只留一份。
- 契约重复 `memory_context.json` 的逐观众数组 → 以 `memory_context` 为唯一权威。

### 12.3 动态分批

- `viewerCap` 变为偏好值；直播分析传 `viewersPerBatchHard = 20`（与既有 200k 上下文模型上限一致）。
- 增长仍受输出预算（`outputBudget * 0.8`）、摘录上限 600、内容预算约束；密集观众不会被强行打包。
- 未显式传 `viewersPerBatchHard` 的调用方（含直接调用 `createViewerMemoryJob` 的测试）保持旧语义。

### 12.4 验证与风险

- 14 场景基线：请求 **-30.6%**、总 Token（按实测字节模拟）**-10.1%**、覆盖与事实完全不变。
- 新增 `tests/unit/ai-token-efficiency.test.mjs` 12 项；全量 **781 passed / 0 failed**。
- **风险（需 P0-3 复核）**：单请求观众数上限从 10 增至最多 20，可能提高真实模型的漏写率；
  兜底仍是「定向补答 + 观众级 Resume」，回退方式是停止传 `viewersPerBatchHard`。
- **风险**：真实 tokenizer 与 `bytes/3` 估算的偏差未在本轮重新校准（历史约 1.366×）。

## 13. P0-3 阶段 A：Provider 兼容性与失败恢复补强（2026-11-14）

完整矩阵与付费计划：`docs/AI_PROVIDER_COMPATIBILITY.md`。**未调用真实付费 API。**

### 13.1 新发现的失败路径

1. **能力测试的 `structuredOutputs` 永远为 false**：路由把 `capabilities.structuredOutputs`
   作为测试入参，而该字段只由测试本身写入。生产环境因此从不发送 `json_schema`，
   所有 Provider 都退化为“文本 Schema + json_object”。修复后由 Provider 目录声明触发探测，
   且只在 session 复杂 Schema 实测通过后记录 `true`。
2. **模型拒绝 `response_format` 时不可恢复**：能力测试 fatal；真实任务按 `client` 错误永久失败。
   现在两条路径都有一次有界降级，并把完整 Schema 追加回提示词。
3. **OpenAI 推理模型 400**：`max_tokens` 不兼容 o-series；`temperature: 0` 只接受默认值；
   `system` 应改为 `developer`。已按模型族分别构造请求，并给推理模型 16K 思考预留上限。
4. **格式拒绝被过度识别**：最初用 `/schema/` 匹配 400，会把 “synthetic schema failure” 这类
   无关错误当成格式拒绝并多发一次请求。已收窄为 `response_format` / `json_schema` /
   `json_object` / `structured outputs`；全量回归捕获并验证。

### 13.2 恢复语义

- 格式降级不改变任务/批次/观众语义，只改变传输契约；降级请求照常计入 attempt、usage、
  `unknownUsageAttempts` 与重试开销。
- 降级持久化到配置（`capabilities.structuredOutputs=false`），后续任务和 Resume 不会重复失败；
  `session`/`memory` 能力保留。
- 失败仍按原分类：429 尊重 `Retry-After`；5xx 指数退避；超时不自动重发；取消不重试；
  空响应一次；截断先拆分/提预算。格式降级是独立的一次性动作，不与这些重试叠加成无限循环。

### 13.3 验证

- 新增 `tests/unit/ai-provider-compat.test.mjs` 13 项、`tests/integration/ai-provider-compat.test.mjs`
  3 项；全量结果见 `docs/STATUS.md` §0.27。
- 阶段 B 已由用户授权并执行；DeepSeek 真实结果见 §14。其他 Provider 仍未验证。

## 14. P0-3 阶段 B：DeepSeek 真实付费验收（2026-11-14）

授权：DeepSeek `deepseek-flash`、$1.25 上限、仅合成数据；50 次真实请求、估算 $0.2553。

### 14.1 真实失败与修复

1. **能力检测空响应**：首次检测 `text` 阶段 `finish-reason-length-empty-content`。
   根因是 DeepSeek V4 默认 thinking（effort=high），32 Token 探测被隐藏推理耗尽。
   修复：显式发送 `thinking: {type: "disabled"}`；重新检测通过，真实任务
   `reasoningTokens=0`。
2. **缺失缓存单价被当作 0**：`Number(null) === 0` 导致缓存命中 Token 不计费。
   修复后缺价按输入价估算并标 `cachePriced=false`，显式 0 才表示免费缓存。
3. **20 人上限语义回归**：真实 A/B 中 20 人上限的有效事实只有 10 人的 73% / 51%。
   RC0 恢复默认 10 人/批；20 仅保留为技术上限与实验参数。

### 14.2 恢复语义实测

- T3（100 观众）：暂停 → 停止进程 → 重启 → Resume → `complete` 100/100。
  usage 8 次成功请求；暂停时 2 次在途请求被取消，未计入 usage（Provider 可能对输入计费）。
  已保存批次未重发；0 重复 topic/statement，0 跨观众证据。
- T4（60 观众日语）：Harness 请求上限在第 3 次触发本地停止（未发送的第 4 次不计费），
  `needs_action`；Resume 后 `complete` 60/60、83 条事实、语言为日语。
- 所有任务 0 重复事实、0 跨观众证据、0 无证据事实。
- 单场报告 schema 1.3.0，4 批 + final；final 正确概括内容、无打赏/争论、模板化趋势。

### 14.3 正式 EXE 真实请求

`scripts/ai-paid-exe-acceptance.mjs`：**11/11**（正式 EXE `69ec022cee31` + 隔离目录 +
DeepSeek 真实请求，40 位合成观众）：

- 未认证 401；combined 任务 202 → complete 40/40；单场报告 schema 1.3.0、topics 5；
  长期画像 79 条事实、semantic 40/40；usage 8 requests / 8 attempts、
  输入 105,982 / 输出 10,356 / 缓存 17,408；估算 $0.04422；
  备份 1,169,923 B；重启后 complete、requests 8→8；完成后 Resume 0 请求。
- 第一次 10/11 只是脚本断言要求 HTTP 200，而 API 对已完成 Resume 返回 202；
  实际 requests 未变，产品行为正确；修正后重跑 11/11。
- 两次 EXE 真实运行合计 16 次请求 / $0.0891；加 in-process 共 66 次 / $0.3444。

### 14.4 仍未验证

- 其他 Provider 的真实 429/5xx/空响应/截断、真实大 Schema、真实费用。
- 真实账单核对；2 次取消请求的计费；thinking 开启时的质量/费用。
- 真实浏览器截图；cap10 仍会漏部分事实。

## 15. RC0-MEMORY-QUALITY：语义质量与度量修正（2026-11-14）

完整报告：`docs/archive/MEMORY_QUALITY.md`。本轮只做离线重评与确定性修复，未新增真实请求。

### 15.1 度量修正

- 旧“有效事实”= `memory_facts` 行数，把 `needs_confirmation` 也算成事实。归档数据显示
  第 1 次 cap10 的 67 行中 37 行是 uncertain，cap20 的 49 行全是 active/stated。
- 因此“20 人事实更少 = 20 人更差”不成立。严格口径（stated + 语义匹配 + 引用支持）
  两次运行方向相反：cap10 15.1% / 29.5%，cap20 24.5% / 18.0%。
- cap10 两次分别多发 4 / 3 个补答请求，cap20 为 0；原始事实总数不是等预算比较。

### 15.2 可靠性结论

- 本地 Schema、ref 映射、证据归属、去重仍可靠；本轮没有发现新的解析/DB 丢失。
- 但“证据属于该观众”不等于“该证据支持该结论”。归档中约 25%–31% 的 stated 事实
  引用原文并不支持结论，这是下一步要解决的真实语义问题。
- `efficiency.factQuality` 现在区分 stated / inferred / uncertain / active /
  needs_confirmation；`factsSaved` 保留兼容，但不再单独代表质量。

### 15.3 确定性修复

- 摘录窗口：包内新增 `excerpt_total/included/omitted/window` 与 manifest
  `batch_plan.excerpt_omitted_messages`；提示词明确禁止推断被省略的早期消息。
  默认仍为最近 120 条/人，未在无真实高频样本时擅自扩大。
- 未改结果 Schema 1.3.0、提示词版本 v13.2、数据库 schema 16、默认 10 人/批。

