# AI Provider 兼容性、真实用量与付费验收计划（P0-3）

本页只记录文本 API。模型目录可见性、Mock 兼容及真实付费响应分别取证。语音识别使用本机 Whisper，文本模型只处理主动选中的字幕、弹幕或报告文本。

## 2026-12-08：动态模型发现（v0.20.0）

| Provider / 地区 | 官方目录与分页 | 实时元数据 | 缺失或失败时 |
| --- | --- | --- | --- |
| OpenAI / Global | [GET /v1/models](https://platform.openai.com/docs/api-reference/models/list)，单页 | 模型 ID | 本地精确 ID 推荐规则；手填 |
| Anthropic / Global | [GET /v1/models](https://platform.claude.com/docs/en/api/models/list)，`after_id` | ID、显示名、生命周期、输入和输出上限（若返回） | 本地精确 ID 推荐规则；手填 |
| DeepSeek / Global | [GET /models](https://api-docs.deepseek.com/api/list-models/)，单页 | ID、名称及响应中的模型限制和能力提示 | 使用已验证模型的本地规则；手填 |
| MiniMax / 中国大陆、国际 | [文本 API](https://platform.minimax.io/docs/api-reference/text-openai-api) 未确认模型目录 | 手填 | 手填，主动检测能力 |
| 百炼 / 北京、新加坡、美国、中国香港 | [Workspace GET /api/v1/models](https://docs.modelstudio.console.alibabacloud.com/en/model-studio/list-models)，`page_no`，需对应地区 Workspace ID | 名称、模态、上下文和输出上限、结构化输出提示 | 地区内置价格与模型；阶梯价格以适用计费规则手填；美国目录可用性待真实确认 |
| OpenRouter / Global | [GET /api/v1/models](https://openrouter.ai/docs/api/api-reference/models/get-models)，单页 | 模态、参数、上下文和输出上限，USD 输入／输出及缓存读单价 | 上次成功列表；手填；目录可见性不能保证路由可用 |
| OpenCode / 按量、Go | [GET /inference/v1/models、/inference/go/v1/models](https://opencode.ai/docs/console/api/models/)，单页 | 模态、模型限制和能力；按量 USD 输入／输出与缓存读单价 | 上次成功列表；Go 订阅额度不换算为平价 Token 定价 |
| Google Gemini / Global | [GET /v1beta/models](https://ai.google.dev/api/models?hl=en)，`pageToken`；密钥用 `x-goog-api-key` | 显示名、生成方法、输入与输出上限 | 内置参考值；网页目录权限不等于兼容生成权限 |
| Preferred Networks / PLaMo / Global | [GET /v1/models](https://docs.dev.plamo.preferredai.jp/en/api#models-api)，单页 | 模型 ID、上下文 | Prime 的 JPY 价格及输出上限来自内置官方参考；专用翻译模型走手动选择 |
| Sakana AI / Global | [GET /v1/models](https://console.sakana.ai/models)，单页 | ID | Namazu 内置 USD 费率；手填 |
| xAI Grok / Global | [GET /v1/models](https://docs.grok.com/developers/rest-api-reference/inference/models)，单页 | 上下文和推理提示（若有）；平价文本费率换算为 USD/百万 Token；阶梯价需手填 | 上次成功列表、手填 |
| Mistral AI / Global | [GET /v1/models](https://docs.mistral.ai/api/endpoint/models)，单页 | 模态能力、上下文及弃用信息 | 内置 USD 参考；手填 |
| 自定义 / 用户端点 | 可选的 `GET <Base URL>/models`，单页，按服务实现 | 根据响应读取标准模型 ID 和显式参数 | 未实现、无权限或非标准响应时手填 |

本轮所有服务商目录协议均以合成响应验证；真实 API Key、账户可见性和真实计费验收均待办。目录调用只读，不发送会话文本。目录有效期 24 小时，刷新成功节流 15 秒，失败退避 30 秒，限流与 5xx 至少 120 秒并尊重有界的 Retry-After。累计分页、响应体、模型数有上限，分页始终使用原始端点；拒绝重定向。已保存配置按配置、地区、端点、Workspace、凭据版本隔离持久缓存；草稿结果仅在进程内缓存。

推荐使用文档确认的精确 ID 规则，以及实时返回的文本、结构化输出和长度元数据。一般模型需明确支持文本与结构化输出，且有至少 32K 上下文和 4K 输出证据，才进入基于元数据的综合候选。质量优先只使用已维护的能力参考；成本候选只比较同币种的正费率，按输入量为输出的四倍计算相对顺序。无可靠综合结论时使用预设或用户选择。免费标签、版本号、价格排名和目录排序均不能单独产生综合推荐。能力检测由用户主动执行，可能计费。

长度和 JSON 能力目录信息属于配置参考，生成协议能力仍由主动检测决定。内置价格有来源链接和参考日期；实时价格属于目录报价，统一每百万 Token。价格未知时保持空白。阶梯价格、推理额外费用、缓存写入与套餐账单不自动折算。

## 2026-12-08：日本市场与商业 API 扩展（本地开发）

| Provider | 官方接口 | 默认模型及候选 | 参考价格，每百万 Token |
| --- | --- | --- | --- |
| Google Gemini | [OpenAI 兼容 Chat Completions](https://ai.google.dev/gemini-api/docs/openai) | `gemini-3.1-flash-lite`、`gemini-3.6-flash`、`gemini-3.1-pro-preview` | Flash-Lite USD 0.25 / 1.50 / 缓存输入 0.025；其他候选价格由用户按适用档填写。[定价](https://ai.google.dev/gemini-api/docs/pricing) |
| Preferred Networks / PLaMo | [Chat Completions](https://docs.dev.plamo.preferredai.jp/en/api) | `plamo-3.1-prime` | JPY 60 / 250。[定价](https://plamo.preferredai.jp/api) |
| Sakana AI | [Chat Completions](https://console.sakana.ai/models?model=sakana-namazu) | `sakana-namazu-v1.0`；Fugu 可手填 | USD 0.95 / 4.00 / 缓存输入 0.15。[定价](https://console.sakana.ai/pricing) |
| xAI Grok | [xAI API](https://docs.x.ai/) | `grok-4.20-0309-non-reasoning`、`grok-4.20-0309-reasoning` | 价格有上下文阶梯，按适用档手填。[定价](https://docs.x.ai/developers/pricing) |
| Mistral AI | [原生 Chat Completions](https://docs.mistral.ai/api/endpoint/chat) | `mistral-small-2603`、`mistral-large-4-0` | Small USD 0.15 / 0.60 / 缓存输入 0.015；Large USD 0.70 / 2.10 / 缓存输入 0.07。[定价](https://docs.mistral.ai/inference/pricing) |

所有模型可手填。分析和长期画像使用已有 JSON Schema 探测与校验，独立翻译沿用轻量 JSON 对象协议，PLaMo 用轻量 Schema 声明翻译字段。PLaMo Prime 上下文为 262,144 Token，输出上限为 20,480；其专用翻译接口参数不同。Namazu 预设显式关闭扩展推理，Gemini 3 低推理并预留有界输出预算，报告和翻译仍检测截断。Gemini 与 Grok 在响应总量证实推理量单列时合并到计费输出，避免重复计费。请求不配置工具、联网搜索或代码执行。

费用沿用币种字段、缓存输入折扣和每任务价格快照。换汇、跨阶梯费用和缓存存储费不在本地估算范围内。价格是可编辑参考值，账单以服务商为准。五家真实付费接口验收待授权与凭据。

## 2026-11-24：v0.19.4 真实翻译服务生命周期

独立合成数据库调用 ReportTranslationService，经真实 deepseek-flash：空缓存报告 2/2 批完成；关闭重开库后仅补缺失末项 1 次，全部完成；再次重开/启动读取缓存，额外请求 0。新授权最多 3 次已用完；仅 15 字合成输入，usage 552 input / 50 output、无 reasoning，估算 USD 0.0002256，非官方账单。原报告/事件/任务/画像 hash 不变，未发送用户数据或写生产库。实际目标报告只读验收全数命中有效缓存，因此不再次付费。

本次确认旧剩余 12 项是跨场缓存索引身份问题，并非 DeepSeek 未翻译。输出协议/Provider 参数未再改；生产服务真实 API 与本地模拟 EXE 分开，其他 Provider 未逐一付费，人工 UAC/干净 Windows 未补验。详细证据见 STATUS §0.68。

## 2026-11-24：v0.19.3 真实 DeepSeek 翻译专项（L3）

用户明确授权最多 3 次真实请求，随后授权其中最后 1 次使用指定第一场报告的 40 个失败字段；不含聊天原文和长期画像，只读用户库。已用完 3 次，不继续调用。

| 验证 | 实际响应 |
| --- | --- |
| 两次无个人数据合成样本，v0.19.2 旧提示词/参数 | 均 40/40 JSON 可解析；content 为 string，无 reasoning_content；stop；输出各 1,125 tokens。不能据此断言 DeepSeek 有系统性响应字段不兼容 |
| 指定失败批次，新协议/预算 | 40/40，所有 ID 唯一且对应，stop；输出 1,276 tokens；输入 1,798 tokens；JSON content 2,289 字，无推理；json_object，max_tokens=4,719 |
| 旧参数缺陷 | 同一批 1,578 原文字符仅给 1,200 输出上限，低于本次完整真实回答所需 1,276；旧解析还忽略 finish_reason，将截断/结构错误合并为 TRANSLATION_INVALID_JSON |

原失败响应未保存，因此不能追溯断言历史那次一定为 length，也不能伪造原始包。已确认预算缺陷并验证目标 40 段在新协议下成功；历史实际运行还已有 97 段成功缓存，不能描述为“所有段落都无法翻译”。原 4 次请求用量为 5,927 input / 3,891 output，程序估算 USD 0.0064473，非官方账单；更早被 SQLite 次生错误覆盖的费用未知。

本轮真实请求合计 input 5,472 / output 3,526；未改 Key/模型/配置、未写真实库。真实 EXE 验收使用本地模拟 Provider，与上述真实 API 验证分开记录。其他 Provider 使用 Mock/既有回归，不宣称本轮逐一付费验收。

官方边界依据：[DeepSeek JSON Output](https://api-docs.deepseek.com/guides/json_mode/)、[Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)：json_object 仍需提示 JSON，max_tokens 需覆盖完整输出；length 可以截断 content，JSON 模式也可能返回空白。

## 2026-11-24 翻译故障修复边界

v0.19.1 EXE + 隔离本地模拟 Provider 返回 401 时，可复现 ERR_INVALID_ARG_TYPE：失败进度中的 usage: undefined 进入 SQLite 参数绑定，覆盖原始 PROVIDER_AUTH_FAILED。v0.19.2 修复省略值并保存真实错误；不修改 DeepSeek 模型、端点或 Credential Manager 协议。该复现证明存在 Provider 无关的本地缺陷，不证明用户此前真实请求一定返回 401；原始 Provider 错误已被旧版覆盖，不能追溯猜测。真实 DeepSeek 付费复测本轮未执行。

- 日期：2026-11-14
- 阶段：**P0-3 阶段 A（免费、只读与 Mock 预验收）**
- 代码基线：本轮修复后的本地提交（见 `docs/STATUS.md` §0.27 与 `docs/HANDOFF.md` §0）
- 结论性质：**DeepSeek `deepseek-flash` 已由用户授权完成真实付费验收（§9）**；其他 Provider
  仍只到 Mock/离线级别，真实计费与真实长期画像语义必须等后续授权。

> 本文是 P0-3 的审计底稿与付费测试方案。测试总费用必须由用户明确批准；本文的金额是
> **按公开单价的估算**，不是账单。

---

## 1. 证据等级

| 级别 | 含义 |
| --- | --- |
| L1 代码已适配 | 有明确的请求构造、响应解析、错误分类与恢复路径 |
| L2 Mock 已验证 | 本地 Mock Provider 驱动的单元/集成测试通过；不联网 |
| L3 真实 Provider 已验证 | 用户授权的真实 Key + 真实计费请求通过，并有 usage/费用证据 |
| L4 尚未验证 | 没有对应证据 |
| L5 已知不兼容 | 文档明确说明不支持，或协议本身无法支持 |

**L2 不能替代 L3。** 本轮只把 L1/L2 做到完整；L3 全部待阶段 B。

---

## 2. Provider 兼容性矩阵（阶段 A 结束状态）

| Provider | 协议 / 端点 | 鉴权 | 结构化输出 | 输出上限参数 | 流式 | usage 语义 | 阶段 A 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OpenAI | Chat Completions `/chat/completions` | `Authorization: Bearer` | `json_schema`（能力测试通过后）+ `json_object` 回退 | `max_completion_tokens`；推理模型不发送 `temperature`；`system`→`developer` | SSE，`stream_options.include_usage` | `prompt_tokens` 含缓存；`prompt_tokens_details.cached_tokens` / `cache_write_tokens`；`completion_tokens_details.reasoning_tokens` 已含在 completion 内 | **L2**（本轮新增推理模型适配、缓存写入解析） |
| DeepSeek | OpenAI-compatible `/chat/completions` | Bearer | 仅 `json_object`（官方文档无 `json_schema`） | `max_tokens`（1–384K）；**显式关闭 thinking** | SSE；官方文档说明最后一帧总带 usage | `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens`，prompt 含缓存 | **L3（`deepseek-flash`，§9）** |
| DashScope / Qwen | compatible-mode `/chat/completions` | Bearer | `json_object`（不发 `json_schema`） | `max_tokens` + `max_completion_tokens`（回答 + 16K 思考预留） | SSE | `prompt_tokens_details.cached_tokens`；`reasoning_content` 只计字符数 | **L2** |
| OpenRouter | `/api/v1/chat/completions` | Bearer + `HTTP-Referer`/`X-Title` | 按模型；能力测试通过后 `json_schema`，拒绝则降级 | `max_tokens`（透传） | SSE | `prompt_tokens_details.cached_tokens`；`usage.cost` 记录为 `providerReportedCost` | **L2**（本轮新增 provider 自报费用采集） |
| OpenCode | Chat Completions `/inference/openai/v1/chat/completions`（Go：`/inference/go/openai/v1/...`） | Bearer `oc_sk_…` + `x-opencode-session`（Go 必需，pay-as-you-go 建议）+ `User-Agent: LiveMemory/<version>` | 仅 `json_object`（目录声明 false；官方未声明 Chat Completions 接受 `json_schema`） | `max_tokens`；`temperature: 0` | SSE；`stream_options.include_usage`（官方文档明确支持） | `prompt_tokens`/`completion_tokens`；`usage.cost`（USD）记录为 `providerReportedCost`；`usage.opencode.tokens` 未解析 | **L1 + L2（Mock；真实 Key 验收待办）** |
| Anthropic | Messages `/messages` | `x-api-key` + `anthropic-version` | 无 `response_format`；Schema 只在提示词里，本地校验 | `max_tokens`（≤32,000） | SSE `message_start` / `content_block_delta` / `message_delta` | `input_tokens` **不含**缓存；`cache_read_input_tokens` + `cache_creation_input_tokens` 归一为总输入 | **L2** |
| MiniMax | OpenAI-compatible（中国/国际区域分开） | Bearer | `json_object`（不发 `json_schema`） | `max_tokens` | SSE；未发送 `stream_options`，usage 可能未知 | 若返回 usage 则按 OpenAI 字段归一；否则 `unknown`，不填 0 | **L2**（仅通用 OpenAI-compatible 路径，无真实样本） |
| 自定义 OpenAI-compatible | 用户 Base URL `/chat/completions` | Bearer（可选） | 能力测试通过后 `json_schema`；拒绝时一次降级 | `max_tokens` | 支持 SSE；拒绝 stream 时一次非流式回退 | 同 OpenAI 字段；自定义服务器可能完全不返回 usage | **L2**（测试中大量使用） |

状态细化：

| 项目 | 状态 |
| --- | --- |
| 请求格式、鉴权、端点、超时/重试、错误分类 | L1 + L2 |
| JSON Schema / JSON Object / prompt-only 三种模式 | L1 + L2 |
| 推理模型参数（`max_completion_tokens`、无 temperature、`developer`） | L1 + L2（本轮修复） |
| 缓存/推理 Token 归一 | L1 + L2 |
| 真实 Provider 的 200/400/429/5xx/截断/空响应 | **DeepSeek L3（§9）**；其他 **L4** |
| 真实长期画像语义质量（10 vs 20） | **DeepSeek L3（§9；20 人回退，见 §9.4）** |
| 真实费用与官方账单核对 | **DeepSeek 估算已记录（§9.6）**；官方账单待用户控制台核对；OpenRouter `usage.cost` 可自动采集 |
| 三语言真实输出 | **L4**（阶段 B 代表性验证） |

已知不兼容 / 边界：

1. **DashScope 原生（非 compatible-mode）协议**不支持；只支持 OpenAI-compatible 端点。
2. **MiniMax 的 Anthropic SDK 路径**未接入；本程序走 OpenAI-compatible 路径。
3. 需要非 Bearer 鉴权、签名、企业网关自定义 Header 的服务不在支持范围内（自定义配置只发
   `Authorization: Bearer` 与 `content-type`）。
4. 不支持 Responses API / Assistants / 工具调用；只使用 Chat Completions 与 Messages。
5. Anthropic 没有 `json_schema` 参数，Schema 只能放在提示词里；结构正确性由本地
   `validateAnalysisImport()` 兜底，不能声称“服务端强制结构化”。
6. 不同 Provider 的 `finish_reason` 词表不同（如 DeepSeek 还有
   `insufficient_system_resource` / `aborted`）；程序只把 `length` / `max_tokens` 视为截断，
   其他值原样记录，不猜测语义。
7. 缓存与推理 Token 的计费折扣依赖用户是否填写缓存单价；未填写时按普通输入价估算，并标记
   `cachePriced=false`，不虚构折扣。

### 2.1 OpenCode Console（2026-11-18 接入）

官方文档：<https://opencode.ai/docs/console/api>、<https://opencode.ai/docs/console/api/inference>、
<https://opencode.ai/docs/console/models>、<https://opencode.ai/docs/console/harnesses>、
<https://opencode.ai/docs/console/go>。

**协议结论：OpenCode Console 是一个多协议网关。** 文本模型可以用 OpenAI Chat Completions、
OpenAI Responses、Anthropic Messages 或 Gemini 调用；Console 会把请求翻译到模型的原生 API。
LiveMemory **只复用已有的 OpenAI-compatible 适配器**（Chat Completions），没有新增第二个适配器。

| 事实 | 值（2026-11-18 核实） |
| --- | --- |
| Pay-as-you-go Base URL | `https://opencode.ai/inference/openai/v1`（文案中的通用前缀是 `https://opencode.ai/inference`） |
| Go Base URL | `https://opencode.ai/inference/go/openai/v1` |
| 模型列表 | Pay-as-you-go：`https://opencode.ai/inference/v1/models`；Go：`https://opencode.ai/inference/go/v1/models`。**不在** `/openai/v1/models` |
| 鉴权 | `Authorization: Bearer oc_sk_…`（个人 Key 或 Service account Key） |
| 必需请求头 | Go：`x-opencode-session` 必填；缺省时 **HTTP 400 `MissingSessionID`**，且在鉴权之前返回。Pay-as-you-go：不强制，但官方建议“每个对话发送稳定 session id” |
| 客户端标识 | 官方要求客户端用自己的 User-Agent，而不是通用 SDK/HTTP 库名 |
| 流式 usage | Chat Completions 的 `stream_options.include_usage` 受支持 |
| 费用字段 | `usage.cost`（USD，实际扣费）；`usage.opencode.billing_source/list_cost/tokens` |
| 模型元数据 | `cost.text.input.price` / `cost.text.output.price` 为 **USD / 1M tokens**；`limit.context`；`capabilities.structured_output`；`type: "chat"` |
| 模型数量 | 2026-11-18 实测 **87** 个 `type=chat` 模型；11 个免费层模型 |
| 免费层限制 | 官方明确：免费层聊天模型**只在 OpenCode 客户端内可用**，其它客户端即使带 Key 也返回 **HTTP 403**。LiveMemory 不是 OpenCode，因此只声明付费模型可用；免费模型会如实失败 |
| 计费模式 | Pay-as-you-go（余额）与 Go 订阅是**不同 Base URL**。两者均可在 LiveMemory 中选择（复用既有 Region 选择器，未新增套餐 UI） |

**为什么需要两个 Region 而不是一个套餐开关**：Base URL 与模型列表 URL 都不同，Go 缺少
`x-opencode-session` 时直接 400。这不是“为了区分套餐加 UI”，而是接入正确性要求；既有
MiniMax / 百炼已经用同一套 Region 选择器表达“不同平台/区域”，OpenCode 沿用该机制。

**LiveMemory 侧实现（最小改动）**：

1. `src/ai/providers/catalog.mjs` 新增 `opencode` 条目（protocol `openai`、两个 region、
   `modelsUrl`、`sessionHeader`、`userAgent`）。
2. `src/ai/providers/adapters.mjs` 仅新增 Provider 专属请求头与模型列表 URL 解析：
   `User-Agent: LiveMemory/<APP_VERSION>`、`x-opencode-session`（值由调用方提供；
   Go 缺失时在**发起网络请求前**抛 `PROVIDER_CONFIG_INVALID` 且 detail=`x-opencode-session-required`），
   以及 `MissingSessionID` → `PROVIDER_CONFIG_INVALID` 的明确映射。
3. `src/ai/providers/session.mjs` 把 session id 定义为**确定性哈希**：`ses_` + sha256 前 32 位。
   同一 `ai_jobs.id` 的批次、聚合、补答、自动重试、暂停/重启/Resume 全部得到同一 id；
   不同任务、翻译任务、能力检测各自隔离。没有新增数据库列，也没有持久化第二个标识。
4. `src/ai/providers/pricing.mjs` 解析 `cost`；缺失价格保持 `unknown`，零价格才是 `api_free`。
5. 其余（分批、结构化输出回退、Token 统计、费用估算、断点恢复、翻译）**完全复用**现有链路。

**未验证 / 剩余限制（不得写成已通过）**：

- 没有真实 OpenCode API Key：**没有发出任何真实推理请求**；真实 200/429/5xx、真实模型输出、
  真实账单、真实 `usage.cost` 均待用户提供 Key 后验收。
- `json_schema` 未声明：官方文档未承诺 Chat Completions 接受 `response_format: json_schema`，
  因此目录设 `supportsStructuredOutputs: false`，走“Schema 在提示词 + 本地校验”的既有路径。
- 部分模型元数据标注 `temperature: false`（Claude 系列）。请求仍按既有 OpenAI-compatible
  形状发送 `temperature: 0`；Console 翻译层是否丢弃该参数未经验证。若真实请求返回 400，
  应作为待修复兼容项记录，不得静默改写成“通过”。
- Go 官方定位是“OpenCode 与其它编码代理”，并说明会监测滥用流量。LiveMemory 按官方要求
  发送自身 User-Agent 与稳定 session id，**不伪装成编码代理**；若平台限制非编码代理流量，
  请求会如实失败，不得绕过。
- 免费层模型对第三方客户端 403；模型列表里会显示其 `$0` 价格，但**不代表 LiveMemory 可用**。

### 2.2 保存流程、联网测试与错误分类（2026-11-18 修复）

**保存与联网测试是两条独立路径。** `POST/PATCH /api/ai/providers/configs` 只做本地格式校验、
加密凭据写入与 JSON 持久化；**不会**调用 Provider 的 `/models` 或 `/chat/completions`。
能力检测是单独的 `POST /api/ai/providers/configs/:id/test`，网络失败、超时、429/5xx 只会
记录为测试失败，不能阻止一个格式合法的配置保存。新增集成测试在保存/编辑期间把 `fetch`
替换为“一调用就失败”的实现，证明保存路径不触网。

**凭据后端（2026-11-18 可靠性改进）**：API Key 不再写入数据目录下的
`secrets/ai-keys.json`，而是写入 **Windows Credential Manager**：

- 每个 `credentialReference` 一个 Generic Credential，target 为
  `LiveMemory/ai-provider/v1/<reference>`；不包含 Provider 名或 Key。
- 由 Windows DPAPI 保护，按当前用户 SID 隔离；`CRED_PERSIST_LOCAL_MACHINE` 在重启后保留。
- 通过固定 PowerShell + 内嵌 C# P/Invoke 调用 `CredWriteW` / `CredReadW` / `CredDeleteW`；
  Key 只经 stdin，不进入 argv、环境变量或临时明文文件。Add-Type 临时目录使用 `<数据目录>\cache`。
- 超过 Win32 2560 字节上限的 Key 自动分块（2400 字节/块），更新/删除时清理旧块。
- 旧 `secrets/ai-keys.json` 只在启动时读取并迁移；先写入新后端、读回校验，全部成功才写
  `ai-keys.migration.json`。旧文件不删除、不改名；不可读时只告警，不阻止新 Key 保存。
- 错误码：`AI_PROVIDER_CREDENTIAL_BACKEND_UNAVAILABLE`（503）、
  `AI_PROVIDER_CREDENTIAL_ACCESS_DENIED`、`AI_PROVIDER_CREDENTIAL_WRITE_FAILED`、
  `AI_PROVIDER_CREDENTIAL_CORRUPT`。均不会显示虚假成功，也不会回退明文。

本次定位并修复的真实缺陷：

| 缺陷 | 根因 | 修复 |
| --- | --- | --- |
| 旧配置 Base URL 末尾有 `/` 时，保存要求重新输入 Key；自定义 Provider 甚至会静默丢失 Key | 前端和服务端都用**原始字符串**比较 Base URL；表单保存会发送官方规范 URL，于是 `https://api.x.com/` 与 `https://api.x.com` 被误判为换端点。自定义路径因此轮换 `credentialReference` 却不写新 Key | 新增 `sameBaseUrl()` / `endpointKey()`，按 URL 规范化后比较（尾斜杠、主机大小写、默认端口等同）；已知 Provider 保存时写回目录中的规范 URL；端点未变时保留原 `credentialReference` 与 Key |
| 从 Provider 官网复制到带尾部换行的 Key，保存报「API 配置无效」 | `#validateKey()` 在 `trim()` **之前**拒绝 `\r\n`；前端直接发送输入框原值 | 前后端都先 trim 外层空白；内部 CR/LF/NUL 仍拒绝（避免损坏 Authorization 头） |
| 所有错误都显示「API 配置无效」 | `providerConfigError()` 对每个已知代码都返回 `errors.aiProviderConfigInvalid`；UI 只读 `messageKey` | 每个校验/存储代码有独立 `messageKey`：必填字段、URL 格式/私网/非 https、未知 Provider/Region、Key 格式、凭据权限、文件锁、磁盘满、只读、数据目录缺失、凭据库不可读、配置不可读、通用保存失败 |
| 凭据写入失败时配置只保存一半，或旧 Key 先被删除 | `create()` 先写 Key 再写配置；`update()` 在写新 Key/保存配置**之前**删除旧 Key | 改为“先校验 → 写新凭据（旧引用保留）→ 保存配置 → 成功后清理旧凭据”；保存失败回滚新凭据并恢复内存配置；同引用覆盖新 Key 失败时恢复旧 Key |
| 凭据库损坏时，下一次保存会覆盖全部已有 Key/平台 Cookie | `EncryptedJsonStore.load()` 对文件缺失、密文损坏、密钥损坏都返回 `null`；`#secretData()` 当成空库 | 新增 `loadDetailed()` 区分 `MISSING` / `INVALID` / `UNREADABLE` / `KEY_MISSING` / `KEY_INVALID`；Provider 凭据库使用 `strictKey`，**任何不可读状态都拒绝写入**，原文件保持字节不变 |
| Provider 配置 JSON 损坏后被静默当成空列表 | `load()` `catch` 后清空，下一次保存覆盖原文件 | 保留原文件为 `ai-providers.json.<reason>-<timestamp>.json`，在 `/api/ai/providers` 的 `loadState` 中报告；部分记录无法识别时也先备份 |
| 通过“自定义 OpenAI-compatible”配置 OpenCode 仍报会话头错误 | 自定义 Provider 没有 `sessionHeader`，Go 端点在鉴权前返回 400 `MissingSessionID` | 仅当 Base URL 主机是 `opencode.ai` 或 `*.opencode.ai` 时，为自定义端点补发 `x-opencode-session` 与 `User-Agent: LiveMemory/<version>`；任意其他自定义主机绝不发送该头 |

**错误展示**：保存/测试错误显示在按钮旁的 `role="alert"` 区域，包含本地化消息、稳定错误码
（如 `AI_PROVIDER_CREDENTIAL_PERMISSION`、`AI_PROVIDER_CREDENTIAL_BACKEND_UNAVAILABLE`）
与必要的路径；不显示 Key、Authorization 头、Cookie 或 Token。`describeError()` 现在把服务端
`details` 作为占位符参数传给 `t()`，修复了 `{path}` 原样显示的问题；`{code}` 也会回退为错误码。
配置加载失败、旧凭据迁移失败与凭据后端不可用会在 Provider 卡片顶部单独告警。迁移失败时旧
`ai-keys.json` 保持原样，用户可直接重新输入 Key，不需要删除配置。

**Windows 管理员账户边界**：`requireAdministrator` 可能让进程运行在另一个管理员账户下，
`%LOCALAPPDATA%` 与 Credential Manager vault 随该账户变化；LiveMemory 不读取其他账户的
vault，也不修改其他账户文件的 ACL。详见 `docs/WINDOWS_RUNTIME.md` §4.2。
本次未改变 UAC、数据目录校验或删除范围规则；仅修正旧凭据文件 ACL 的授权顺序与权限位
（AI Key 新路径不使用该 ACL）。

---

## 3. 本轮修复的确定性缺陷（离线可复现）

### 3.1 结构化输出能力检测是循环的（严重）

- 位置：`src/server/routes.mjs` 能力测试路由传入
  `supportsStructuredOutputs: config.capabilities?.structuredOutputs === true`。
- 问题：`capabilities.structuredOutputs` 只由这次能力测试写入。首次测试时它必为 `false`，
  测试只发 `json_object`，因此永远写不回 `true`。结果是：
  - OpenAI / OpenRouter 的真实用户**永远走不到** `response_format: json_schema`；
  - RC0-AI-EFFICIENCY 声称的“Schema 只发一次、每请求省 1.5–3.9 KiB”在生产中**没有生效**；
  - Mock 测试直接给 `verifyProviderConfig` 传 `supportsStructuredOutputs: true`，因此没有
    暴露该问题。
- 复现（Phase A 实测）：用路由同样的入参调用 `verifyProviderConfig`，捕获到的
  `response_format` 序列为 `none, json_object, json_object, json_object`；
  `capabilities.structuredOutputs=false`。改为 provider 声明后序列为
  `none, json_schema, json_schema, json_schema`，且只在 session 复杂 Schema 通过后才记为
  `true`。
- 修复：路由传入 provider 声明（`config.supportsStructuredOutputs`，来自目录）或已记录的
  能力；`verify` 只在 session 阶段用 `json_schema` 成功且本地组装/校验通过时才写
  `structuredOutputs=true`。

### 3.2 模型拒绝 `response_format` 时任务永久失败

- 旧行为：能力测试直接 fatal，后续阶段全部跳过；真实分析任务收到 400/422 后按
  `client` 错误永久失败，用户只能换模型。
- 修复：
  - 能力测试：仅当 400/422 且错误信息指向 format/schema 时，**一次**降级到
    `json_object`，继续完成其余阶段；不会把降级冒充为结构化能力。
  - 真实任务：`requestOnce()` 做有界降级 `json_schema → json_object → prompt-only`。
    降级时把完整 JSON Schema **追加回提示词**（因为结构化模式的提示词只留了一行指针），
    所以输出契约没有丢失；`structuredOutputs` 持久化降为 `false`，后续任务与 Resume 不再
    重复失败。每次请求最多 2 次降级，仍计入真实 attempt 与 usage。

### 3.3 OpenAI 推理模型的请求参数不兼容

- 官方文档：`max_tokens` 已废弃，且 **不能用于 o-series**；推理模型的
  `temperature` 只接受默认值；o-series / GPT-5+ 用 `developer` 取代 `system`。
- 旧行为：所有 OpenAI 请求都发 `max_tokens` + `temperature: 0` + `system`，推理模型会 400。
- 修复：
  - `providerId === 'openai'` 使用 `max_completion_tokens`（回答 + 推理的总上限）；
  - 识别 o-series / GPT-5+ 时不再发 `temperature`，并把 `system` 映射为 `developer`；
  - 推理模型增加 16,000 Token 的“思考预留”（只是上限，不花未使用的 Token），避免
    6,000 的回答预算被思考吃光后返回空 + `length`。
  - 非 OpenAI 家族保持原 `max_tokens` 形状；DashScope 仍额外发 `max_completion_tokens`。

### 3.4 OpenAI 缓存写入 Token 未被解析

- OpenAI 当前字段是 `prompt_tokens_details.cache_write_tokens`；旧代码只读
  `prompt_cache_write_tokens` / `cache_creation_tokens`，因此缓存写入永远是 0。
- 修复并新增单测。缓存读取仍按“包含在输入内”处理，不与输入相加；Anthropic 仍按
  “input + cache_read + cache_write”归一。**没有把缓存/推理 Token 简单重复相加。**

### 3.5 OpenRouter 自报费用未保存

- OpenRouter 在 `usage.cost` 返回实际扣费（credits，锚定 USD）。旧代码读取后丢弃。
- 修复：归一为 `providerReportedCost`，按请求累计并写入 `ai_jobs.usage_json`
  与 `/api/ai/analyze/status.efficiency`；与本地“Token × 用户单价”的估算费用**分开**保存。
  没有自报费用的请求计入 `providerCostRequests`，因此部分数据不会被冒充为完整账单。

---

## 4. 用量与费用口径

| 字段 | 含义 | 归一规则 |
| --- | --- | --- |
| `inputTokens` | 计费输入总量 | OpenAI/DeepSeek/DashScope `prompt_tokens` 已含缓存；Anthropic `input + cache_read + cache_write` |
| `cachedInputTokens` | 输入中的缓存命中子集 | 永远 `≤ inputTokens`；不额外加到输入 |
| `cacheWriteInputTokens` | 缓存写入 | OpenAI `prompt_tokens_details.cache_write_tokens`；Anthropic `cache_creation_input_tokens` |
| `outputTokens` | 计费输出 | `completion_tokens` / `output_tokens`；推理 Token 已包含在内 |
| `reasoningTokens` | 推理 Token | 单独展示，**不**再加到 output |
| `providerReportedCost` | Provider 自报扣费 | 仅 OpenRouter 当前提供；与估算费用分开 |
| `cost` | 估算费用 | Token × 用户填写单价；缺价格时 `null`，界面显示“费用未知” |
| `requests` | 带 usage 的响应数 | 旧口径保留 |
| `attempts` | 实际发送的尝试数 | 含失败与无 usage 的请求；取消不计 |
| `unknownUsageAttempts` | 无 usage 的尝试数 | Token 保持未知，不填 0 |

费用上界（阶段 B 的硬上限依据）：

```text
input tokens ≤ 请求体字节数            （一个 token 至少 1 字节，字节数是安全上界）
output tokens ≤ 每次请求的 max output  （memory ≤ 8,192；session 批次 ≤ 8,000；final ≤ 16,000；
                                        OpenAI 推理模型另有 16,000 思考预留上限，但只按实际用量计费）
最大费用 = Σ(请求体字节 × 输入单价 / 1e6) + Σ(输出上限 × 输出单价 / 1e6)
```

该上界故意忽略缓存折扣，因此是保守上界；实际费用通常明显更低。Provider 的账单以官方为准，
本程序只能给“估算费用”或 Provider 自报费用。

---

## 5. 10 人与自适应 20 人批次的离线对照（结构层）

同一合成数据、同一 Mock 语义、同一 Provider 配置，仅观众上限不同：

| 数据 | 上限 | 请求 | 批次 | 输入 Token（模拟） | 输出 Token（模拟） | 请求字节 | 覆盖 | 事实 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 25 观众 / 200 消息 | 10 | 3 | 3 | 25,881 | 2,304 | 82,818 | 25/25 | 25 |
| 25 观众 / 200 消息 | 自适应 20 | 2 | 2 | 22,898 | 2,308 | 73,271 | 25/25 | 25 |
| 100 观众 / 1,000 消息 | 10 | 10 | 10 | 113,038 | 9,210 | 361,706 | 100/100 | 100 |
| 100 观众 / 1,000 消息 | 自适应 20 | 6 | 6 | 101,310 | 9,252 | 324,183 | 100/100 | 100 |

结论（仅结构层）：20 人上限在稀疏观众上减少 33–40% 请求、约 10% 输入字节，覆盖与事实数不变。
**这不等于语义质量不下降**；Mock 的事实是确定性生成，不能证明真实模型在更大批次里不漏写、
不串证据、不编造。语义结论必须等阶段 B 的盲评。

复现：

```bat
node scripts/ai-efficiency-baseline.mjs --only s1-small-25-viewers --viewer-cap 10 --label p03-cap10
node scripts/ai-efficiency-baseline.mjs --only s1-small-25-viewers --viewer-cap 20 --label p03-cap20
```

`--viewer-cap` 是 harness 注入的 runner 构造参数（只能收紧上限），不是 HTTP/配置/UI 开关。

---

## 6. 自动化测试（阶段 A）

| 文件 | 用例 | 覆盖 |
| --- | --- | --- |
| `tests/unit/ai-provider-compat.test.mjs` | 9 | 缓存写入字段、推理模型识别、OpenAI 参数形状、其他家族参数形状、思考预留、能力测试 `json_schema`、一次降级、无关 400 仍失败、自报费用分离 |
| `tests/integration/ai-provider-compat.test.mjs` | 3 | 真实 HTTP 路由首次测试即发 `json_schema` 并持久化；真实任务拒绝 Schema 后一次降级 + 契约回填 + usage 归因 + 持久化降级；10/20 上限同数据批次规划与覆盖 |

回归保证：既有 781 项测试在改动前全绿（2026-11-14，235,750 ms）；本轮新增 12 项后全量结果
见 `docs/STATUS.md` §0.27。

未覆盖（必须在阶段 B 或后续补）：其他 Provider 的真实 429/5xx/空响应/截断、真实
`json_schema` 大 Schema 接受度（OpenAI/OpenRouter）、非 DeepSeek 的真实缓存命中与费用、
其他 Provider 的真实长期画像语义、真实浏览器点击。DeepSeek 的 429/5xx 未刻意制造；
其空响应/截断由 Mock 覆盖，真实样本尚未出现。

---

## 7. 阶段 B 付费测试计划（待用户批准）

> **在用户明确批准前不会发送任何真实请求。** “以前填过 Key”不构成授权。

### 7.1 数据

- 默认：**合成数据**（`scripts/ai-efficiency-baseline.mjs` 同一生成器；语言可 zh-CN/ja/en）。
  不含真实观众身份、真实聊天或真实长期画像，隐私风险最低。
- 可选：用户明确授权的脱敏真实数据。只在该独立数据目录中使用，不写入报告原文。
- 所有测试使用 `tests/.tmp/paid-<timestamp>` 隔离目录；不读写生产数据库。

### 7.2 任务与预算（推荐 Plan A，硬上限 $1.25）

| 任务 | 数据 | 请求上界 | 输入字节上界 | 输出 Token 上界 | 说明 |
| --- | --- | --- | --- | --- | --- |
| T0 能力测试 | 3 位合成观众 | 5 | ~8 KB | 1,296 | 每个 Provider 一次；包含 text/json/session/memory |
| T1 单场 + 长期画像 | 80 观众 / 800 消息 | 9 | 502,675 | 80,960 | 3 个 session 批 + final + 5 个 memory 批 |
| T2 10 vs 20 语义对照 | 25 观众 / 200 消息 | 5 | 156,089 | 40,960 | 同一数据两份隔离副本，cap 10 与 20 各一次 |
| T3 规模验证（仅 20） | 100 观众 / 1,000 消息 | 6 | 324,183 | 49,152 | 覆盖/漏写/补答率，不做 A/B |
| T4 日语较长画像 | 60 观众 / 600 消息 | 4 | 357,913 | 32,768 | 输出语言 ja，检查是否无故回英语 |
| T5 Resume | 复用 T3 | 0 新增数据 | 0 | 0 | 中途暂停/重启，只处理剩余批次 |
| T7 正式 EXE | 同 T0 + T1 | 14 | 510,675 | 82,256 | EXE + 用户 UI 填 Key + 真实请求 |
| **合计上界** | | **43** | **1,859,535 B** | **287,392** | 不含最多 20% 重试余量 |

上界费用（按 2026-11-14 官方单价，忽略缓存折扣）：

| 模型 | 输入单价 | 输出单价 | 上界 | 预计实际 |
| --- | --- | --- | --- | --- |
| DeepSeek `deepseek-flash`（高峰） | $0.30/M | $1.20/M | **~$0.90** | ~$0.25–0.40 |
| DeepSeek `deepseek-flash`（非高峰） | $0.15/M | $0.60/M | ~$0.45 | ~$0.12–0.20 |
| Anthropic `claude-haiku-5.5`（≤100K 提示） | $0.10/M | $0.50/M | ~$0.33 | ~$0.08–0.15 |
| OpenAI `gpt-5-mini` | $0.25/M | $2.00/M | ~$1.04 | ~$0.30–0.50 |
| OpenAI `gpt-4.1-mini` | $0.40/M | $1.60/M | ~$1.20 | ~$0.35–0.55 |

Plan A 的 **$1.25** 硬上限覆盖上表任一单一模型；推荐 DeepSeek 或 Haiku 5.5。
Plan B（可选，$2.50）在 Plan A 基础上增加第二个 Provider 的 T0+T1 与 T3 的 cap10/cap20
对照；只有在 Plan A 结果正常且用户再次确认后才执行。

单价依据（2026-11-14 查询，执行前必须由用户再次确认；价格可能变化）：

- DeepSeek：<https://api-docs.deepseek.com/quick_start/pricing>（deepseek-flash，高峰/非高峰两档）
- OpenAI：<https://developers.openai.com/api/docs/pricing>（标准档）
- Anthropic：<https://platform.claude.com/docs/en/about-claude/pricing>（Haiku 5.5 ≤100K 提示档）

若用户实际账号有折扣、区域加价、企业网关或价格已调整，以用户确认的单价为准；上表只用于
给出“数量级 + 保守上界”，不是报价。

DeepSeek 高峰时段为 UTC 01:00–04:00 与 06:00–10:00（周一至周五），即北京时间
09:00–12:00 与 14:00–18:00；其他时间为非高峰半价。

**硬性停止**：harness 在请求数达到上表上界时立即取消任务；不使用无限重试。若用户批准的上限
低于上界，则按任务分批执行，每批完成后重新确认是否继续。

**费用上界无法做到逐分钱精确的原因**：真实 tokenizer 与估算不同、Provider 可能在失败请求上
计费、汇率与价格可能变化。因此用“请求字节 + 输出上限”给出保守上界；若需要绝对账单，只能以
Provider 控制台的账单为准。

### 7.3 模型与 Provider 选择

必须由用户明确选择，不默认用最贵模型、不自动遍历全部 Provider。建议：

| 方案 | Provider / 模型 | 理由 |
| --- | --- | --- |
| 推荐 | DeepSeek `deepseek-flash` | 便宜、1M 上下文、JSON Object、官方中文/日文友好；不适合 `json_schema` 路径 |
| 第二 | Anthropic `claude-haiku-5.5` | 便宜、Messages 协议、无 `response_format`，可验证纯提示词路径 |
| 第三 | OpenAI `gpt-5-mini` 或 `gpt-4.1-mini` | 验证 `json_schema` 与推理模型参数；稍贵 |

若只验证一个 Provider，只能声明该 Provider 通过；其余保持 L4。

### 7.4 语义质量评估（10 vs 20）

- 盲评：把 cap10 与 cap20 的事实合并、打乱观众顺序、去掉批次信息后人工逐条核对证据。
- 指标：覆盖率、长期画像生成率、有效事实数、事实准确性、证据是否来自正确观众、
  跨观众证据污染、重要事实遗漏、无证据推断、重复事实、Schema 失败、`MEMORY_VIEWER_UPDATE_MISSING`、
  `AI_IMPORT_INVALID`、补答率、平均耗时、实际 Token、实际费用。
- 不以模型自评作为唯一证据；每份画像至少有 1 条可人工核对的证据原文。
- 温度：程序发送 `temperature: 0`（推理模型不发送，使用默认值）；同一配置重复 2 次，
  记录 `seed` 是否可用（当前程序不发送 seed）。
- 判定：若 20 人批次的证据归属、事实准确性或补答率明显变差，停止 20 人默认策略，恢复
  `viewersPerBatchHard=10`（代码层回退点）。

### 7.5 Resume / 失败验收

- 真实付费只做**可控暂停/重启**的 Resume：暂停 → 停止进程 → 重启 → 继续；不故意制造
  大量 429/500。
- 429/500/空响应/截断/`length`/补答失败/跨观众证据用 Mock 验证（已有覆盖，阶段 B 复跑
  相关套件）。
- 检查：已完成批次不重发、已保存事实不丢、单批失败不丢整场、补答只处理缺失观众、
  Resume 只处理未完成部分、失败 usage 可归因、统计失败不阻断分析。

### 7.6 隐私

- 默认合成数据；不发真实聊天/观众身份/长期画像。
- 不记录 API Key、OAuth Token、Cookie、完整聊天正文；报告只含聚合数字与脱敏证据片段。
- 测试使用独立数据目录；不修改生产数据库；生成的分析包与数据库在测试后删除或保留在
  `tests/.tmp`（gitignore）。

---

## 8. 阶段 A 结论（历史）

- 代码级兼容性缺口已修复并有离线证据：结构化输出开关、format 降级、OpenAI 推理模型参数、
  缓存写入解析、Provider 自报费用。
- 阶段 A 结束时 7 个 Provider 全部达到 **L1+L2**；没有一个达到 **L3**。
- 阶段 B 已在用户明确授权后执行（Plan A / DeepSeek `deepseek-flash` / $1.25 上限 /
  仅合成数据），结果见 §9。其他 Provider 仍为 L2/L4。

## 9. 阶段 B 真实付费验收结果（2026-11-14）

### 9.1 授权与执行边界

- 用户明确授权：**Plan A / DeepSeek `deepseek-flash` / 硬上限 $1.25 / 仅合成数据**。
- 使用独立数据目录 `tests/.tmp/paid-p03/`；未读取生产 `secrets/`，未修改生产数据库。
- 用户在隔离控制台的**真实浏览器 UI** 中录入 Key、填写价格并点击能力检测；Harness 未接触
  明文 Key，也未把 Key 写入日志/报告。
- 实际 Provider 请求：in-process **50 次 Harness 计数 / $0.2553**（其中 T4 的 2 次本地
  预算停止未发出；T3 的 2 次暂停取消已发出但未计入 usage）；正式 EXE **16 次 / $0.0891**
  （两次运行，含一次脚本断言修正后的重跑）；合计 **66 次计数 / $0.3444**，占授权额度 27.6%。
  未扩大规模、未遍历其他 Provider。费用按 Provider usage 计算；未发出请求不计费。

### 9.2 能力检测与第一个真实缺陷

- 首次检测：`partial`，失败阶段 `text`，错误 `finish-reason-length-empty-content`；
  2 次请求、输入 140 / 输出 8 Tokens。
- 根因：DeepSeek V4 默认开启 thinking（effort=high），32 Token 探测预算被隐藏推理耗尽，
  返回空内容 + `finish_reason=length`。不是 Key/网络/格式问题。
- 修复：对 DeepSeek 显式发送 `thinking: {type: "disabled"}`（官方文档参数），使
  `max_tokens` 回归为回答预算，避免 6,000 的画像预算被思考吃掉。
- 重新检测：`passed`，`network/auth/text/json/session/memory/multilingual=true`，
  `structuredOutputs=false`（DeepSeek 无 `json_schema`，符合预期）；4 次带 usage 请求
  （另有 1 次 `/models`）、输入 577 / 输出 237 / 推理 0 / 缓存 0，估算 $0.0004575。

### 9.3 真实任务结果

| 任务 | 数据/语言 | 状态 | 覆盖 | 事实 | 批次 | 请求 | 输入 | 输出 | 缓存 | 估算费用 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T0 能力检测 | 3 位合成观众 | passed | — | — | — | 5 | 577 | 237 | 0 | $0.00046 |
| T1 单场 + 画像 | 80 观众 / 800 消息 / zh-CN | complete | 80/80 | 85 | session 4+final，memory 5 | 11 | 201,271 | 14,960 | 18,944 | $0.07833 |
| T2 A/B 第 1 次 cap10 | 25 / 200 / zh-CN | complete | 25/25 | **67** | 3 | 7 | 62,048 | 9,209 | 32,000 | $0.02967 |
| T2 A/B 第 1 次 cap20 | 25 / 200 / zh-CN | complete | 25/25 | **49** | 2 | 2 | 24,487 | 3,297 | 1,536 | $0.01130 |
| T3 规模 + Resume | 100 / 1,000 / zh-CN | complete | 100/100 | 243 | 6 | 10（8 usage + 2 取消） | 155,578 | 19,499 | 81,280 | $0.07007 |
| T4 日语画像 | 60 / 600 / ja | complete（先被 Harness 上限中断，后 Resume） | 60/60 | 83 | 4 | 7（4 usage + 3 预算中断） | 72,464 | 7,023 | 3,456 | $0.03017 |
| T2 A/B 第 2 次 cap10 | 25 / 200 / zh-CN | complete | 25/25 | **74** | 3 | 6 | 50,088 | 8,104 | 22,912 | $0.02475 |
| T2 A/B 第 2 次 cap20 | 25 / 200 / zh-CN | complete | 25/25 | **38** | 2 | 2 | 24,475 | 2,686 | 1,536 | $0.01057 |

**总计**：in-process 50 次 Harness 计数（T4 的 2 次本地预算停止未发出；T3 的 2 次暂停取消
已发出但未计入 usage）；估算 **$0.2553**（缓存按输入价计；实际 DeepSeek 缓存命中
价格更低，账单应低于该值）。T0 之后没有未知 usage；T4 的 3 次“预算中断”是 Harness 在
发送前抛出的本地停止，**不是 Provider 请求、不产生费用**。

### 9.4 10 vs 20 真实语义观察（RC0-MEMORY-QUALITY 已修正口径）

**原始观察（历史，只统计 `memory_facts` 行数）：**

- 第 1 次：67 → 49 条事实（73%）；第 2 次：74 → 38 条（51%）。
- 第 2 次 cap20 的第一个批次含 17 位观众，只产生 17 条操作（每人 1 条）；
  cap10 的 10 人批次分别产生 37 / 11 / 26 条（这是第 2 次运行，不是第 1 次）。

**修正（2026-11-14，离线重评归档结果，无新请求）：**

- 行数不是质量：第 1 次 cap10 的 67 行 = 28 stated + 2 inferred + **37 uncertain
  (`needs_confirmation`)**；第 1 次 cap20 的 49 行 = 47 stated + 2 inferred + 0 uncertain。
- 请求预算不对等：cap10 两次分别 7 / 6 次请求，其中 4 / 3 次是补答；cap20 两次都是 2 次请求、
  0 补答。原始总数不是等请求比较。
- 严格口径（stated + 语义匹配 + 引用原文支持）两次方向相反：
  cap10 召回 15.1% / 29.5%，cap20 24.5% / 18.0%；重要事实召回 7.7% / 19.2% vs
  23.1% / 19.2%；准确率 75.0% / 68.9% vs 72.3% / 74.3%。
- 20 人批次每请求/每 Token 更省（Token/正确事实 817/1,045 vs 3,393/1,386），
  但运行间方差大，**不能宣布任何一方质量更优**。
- **决定不变：保留默认 10 人/批作为保守选择**，但撤销“20 人已被证明更差”的结论；
  20 人只有在等请求预算、重复 ≥3 次并使用严格口径复测后才能重新评估。
- 详细数字、逐条复核与残余风险见 `docs/archive/MEMORY_QUALITY.md`。

### 9.5 结构质量、语言与证据

- 所有真实任务：**0 重复 topic、0 重复 statement、0 跨观众证据、0 无证据事实**。
- zh-CN 事实 CJK 比例 **0.949**；ja 事实 kana 比例 **0.649**、CJK **0.984**，未出现
  无故返回英语。
- T1 单场报告：schema 1.3.0，4 个批次 + 1 个 final；final 正确概括 13 分钟、固定话题循环、
  无打赏/争论、第 3 批起模板化、设备求助未获回应；topics 6 / sentiment 6 / highlights 6。
- T3 100 观众：100/100，243 条事实，6 批；中途暂停、重启、Resume 后完成，未重发已完成批次
  （usage 8 次；2 次在途请求被取消，DeepSeek 可能对其中输入计费，未计入估算）。
- T4 60 观众日语：60/60，83 条事实；语言正确。
- **未验证**：cap10 仍会漏部分事实；thinking 关闭与开启的质量/成本对照；真实账单；
  其他 Provider；真实 EXE 的真实 Key 流程（见 §9.6 若完成）。

### 9.6 费用与账单口径

- 上表费用 = Provider 返回的 input/output/cached Token × 用户在隔离配置中填写的
  $0.30/$1.20；缓存按输入价计，**故意保守**。DeepSeek 不返回 `usage.cost`，因此没有
  Provider 自报费用可交叉核对。
- 缓存命中合计 **161,664 Tokens**；若按 DeepSeek 高峰缓存价 $0.006/M 计算，估算可再低约
  $0.048；非高峰单价减半。实际账单预计 **低于 $0.26**。
- 2 次取消请求的输入费用未计入；保守上界约 +$0.012。加上正式 EXE 的 16 次请求，
  **全部真实测试的保守估算为 $0.3444**（含一次脚本断言修正后的重跑），仍远低于 $1.25。
- 真实 usage 合计（in-process + EXE）：**input 802,872 / output 86,276 / cached 195,200 /
  reasoning 0**；60 个带 usage 的响应（in-process 44 + EXE 16）。
- 能力检测与任务费用都来自真实 usage；没有把 Mock/模拟 Token 混入。

### 9.7 仍未完成 / 剩余风险

1. **只验证了 DeepSeek**。OpenAI / Anthropic / DashScope / OpenRouter / MiniMax /
   自定义仍为 L2，不得宣称通过。
2. cap10 仍会漏事实；10 人只是“比 20 人好”的保守基线，不是“已解决长期画像质量”。
3. thinking 被关闭；若未来启用 thinking，需要重新验证输出预算、费用与事实质量。
4. 真实账单需要用户在 DeepSeek 控制台核对；本文只有估算。
5. 真实 EXE 的真实 Key 流程见 §9.8；真实浏览器截图未采集。
6. 样本是合成且高度重复的聊天；真实主播聊天的噪声、混合语言与长尾事实仍未验证。

### 9.8 正式 EXE 真实请求

`scripts/ai-paid-exe-acceptance.mjs`：**11/11**。正式 EXE `69ec022cee31`（commit `f9b0cda`）
+ 隔离目录 + 用户已录入的 DeepSeek 配置 + 真实请求（40 位合成观众 / 400 条消息 / zh-CN）：

- 启动/认证：buildId 正确；未认证 AI 状态 401；真实 combined 任务 HTTP 202。
- 结果：`complete` 40/40，79 条事实，semantic 40/40；单场报告 schema 1.3.0、mode final、
  topics 5；usage 8 requests / 8 attempts、输入 105,982 / 输出 10,356 / 缓存 17,408；
  估算费用 **$0.0442218**；备份 1,169,923 bytes；重启后 `complete`、requests 8→8；
  完成后重复 Resume 0 Provider 请求。
- 第一次运行 10/11：唯一 FAIL 是脚本断言要求 HTTP 200，而 API 对已完成 Resume 返回 202；
  实际 requests 未变，产品行为正确。修正断言后重跑 11/11（两次合计 $0.0891）。
- **性质**：正式 EXE + 隔离目录 + 真实请求；不是 Mock，也不是生产数据。

