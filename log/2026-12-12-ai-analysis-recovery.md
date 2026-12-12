# 2026-12-12 · v0.21.2 语音分析自动恢复

## 真实故障

- 场次：`ses_01M9JAGZ5HXD426HYNFA`（YouTube，约 41 分钟，41 个有效语音分段，5 个中间汇总）。
- 任务：`1cb1e1e4-327e-4790-ab99-f5fb7e529675`，状态 `failed`，最终汇总 `merge part 6 level 2`。
- 最后一次诊断：HTTP 200、`finishReason=stop`、`SCHEMA_MAX_LENGTH summary`、`outputBytes≈1,946–1,988`。
- `part=-5` 共记录 8 次同节点拒绝；`part=-4` 为 60 请求 / 8 重试 / 143,035 输入 / 20,818 输出 / 估算 USD 0.0678921；最终汇总阶段 13 请求 / 4 重试 / 4,584 重试 Token。
- 旧 Schema 与提示词都要求 `summary` 最多 400 字符；正常 41 分钟日语摘要约 600 字符（UTF-8 约 2 KB）。没有本地压缩、没有字段级修复；第二次通用纠错即停止，手动“继续”重置进度中的重试额度。

## 代码变更

- 新增 `src/transcripts/limits.mjs`：统一目标/软/硬长度，最终摘要 1,500/2,200/3,000；分段与中间 420/640/900 与 360/640/900；标题 120/220/300；描述 280/500/700；要点 80/160/240；cue 上限 6、要点上限 5。
- `src/shared/text.mjs`、`src/ai/import/schema-validator.mjs`：字符串长度按 Unicode code point；保留 100k 字符的 UTF-16 资源守卫。
- `src/transcripts/knowledge.mjs`：按上下文构建分段/组装 Schema；校验错误保留 `actual/max/min` 参数。
- 新增 `src/transcripts/repair.mjs`：本地空白/相邻重复句/数组去重与上限；超长字段一次定向压缩请求；多字段合并；路径读写与合并后复验。
- `src/transcripts/response.mjs`：`normalize`/`repair` 回调；字段级修复优先于盲重试；真实长度诊断；同节点连续相同错误停止；截断提高预算。
- `src/transcripts/reduction.mjs`：最终/中间分别使用 3,000/900 硬上限；提示词目标 990–1,500 与 288–360；缓存接受 `speech-summary-v1` 旧提示词哈希；输出预算 1,600/2,400 与 640/960。
- `src/transcripts/analysis.mjs`：`progress` 持久化请求/重试/连续错误/自动续跑；`runWithAutoRecovery` 最多 2 次续跑；`AUTO_RECOVERY_EXHAUSTED`；`part=-6` 保存重启恢复次数；`resumeInterrupted()` 只恢复一次；手动继续不重置预算。
- `src/server/index.mjs`：生产启动后自动恢复中断语音任务（测试注入 `auto` 时跳过）。
- `src/web/js/pages/transcripts.js` + 十语字典：显示自动续跑、局部修复、压缩、复用分段、验证实际/上限、恢复统计与预算耗尽；新增 9 键（2,500）。

## 真实恢复证据（隔离副本）

- 原库只读复制到 `tests/.tmp/acceptance-2026-12-12`，使用原 DeepSeek 配置与真实 API Key（Credential Manager）。
- 恢复结果：`complete`；41/41 分段、5 个中间汇总复用；最终汇总 1 请求 + 融合 5 请求 = 6 请求；新增输入 8,140 / 输出 4,140 Token；估算 +USD 0.00741。
- 报告：完整校验通过；19 话题、13 氛围、13 讨论、10 回看、159 条证据全部可用；纯语音摘要 701 字符，综合摘要 342 字符；`sourcePlan.update=false`。
- 观众画像/记忆任务/场次/事件计数与恢复前完全一致；生产数据库未写入。
- **发布 EXE 复验**：`dist/release-v0.21.2/LiveMemory.exe`（Build `355f7f374aaa`）在另一隔离副本完成同一任务：失败 41/5 → complete；66 请求 / 151,175 输入 / 24,783 输出；语音摘要 702 字符，综合摘要 362 字符，话题 19/18；事件/场次/画像/记忆任务计数不变。

## 测试

- 定向：`transcript-limits-repair` 7/7；`transcript-recovery` 2/2；`transcripts` 11/11。
- 全量与构建结果见 `docs/TEST_PLAN.md`、`docs/STATUS.md`。

## 未完成 / 限制

- 未保存旧失败原始响应，无法逐字比较长度；基于字节数与同任务复现。
- 真实压缩路径仅 Mock 覆盖；未故意制造一次真实超长压缩请求。
- 生产数据库未写；运行中的 v0.21.1 需要安装新 EXE 后点一次“继续”。
- 下载信誉门禁（Edge/Defender）仍未通过，未自动晋级 Latest。
