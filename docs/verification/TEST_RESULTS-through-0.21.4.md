> 历史快照，基线 82b0143（2026-12-13）。当前入口见 [工程状态](../STATUS.md)。

# 测试计划与结果（TEST_PLAN）

## 2026-12-12 · v0.21.4 独立发行包

- 重新下载 v0.21.3-rc.3 原始 EXE，尺寸 159,452,160 B，SHA-256 与 rc.4 目录的验收件及 GitHub 校验资产一致。隔离运行副本没有伴随程序，归档状态复现 `enabled=false`。
- 新增固定组件缓存、校验失败、并发初始化、中断残留及磁盘写入失败的回归。打包验收从单 EXE 启动、清空开发 PATH、分离工作目录及使用含空格和多语字符的测试路径。
- 全量 Node 24.24.0 标准进程隔离共 1,615 项，1,611 通过、2 失败、2 跳过，248.88 秒。两个失败均为 Bilibili 凭据夹具的删除环节。在旧提交 `9ec8baa` 中以相同环境和断言重跑，结果同为 4 通过、2 失败。
- 本机隔离 EXE 启动 11/11、帮助与十语字典 14/14，包含重启复用、字幕导入和 Schema 17→18 备份迁移。C 盘重命名 EXE 副本由独立 D 盘工作目录启动，HTTP 健康检查返回正确 Build。C 盘数据目录的自动化夹具创建受到该宿主限制。
- 真实授权 YouTube 归档 `udux9fzIeBc` 的原语自动字幕 3,101 条，独立音轨 34,514,915 B。获取字幕前无归档缓存，获取音轨前主动移除该缓存，两次自动初始化均完成。短日语 WAV 经内嵌 Whisper 产生一条字幕，移除已释放 CLI 后仍完成。真实音轨样本已有字幕，因此无字幕直播的自动回退流程仍待实测。浏览器 Web Audio 承担音频解码，本轮没有 FFmpeg。
- 原始发行 EXE 的 PE 清单是 `requireAdministrator`。功能测试用只调整清单的副本。测试机 Defender 实时保护开启，引擎 `1.1.26110.6`、签名 `1.465.53.0`，相同哈希副本按需扫描无匹配检测记录。干净 Windows、交互 UAC、Edge 下载和 SmartScreen 信誉仍待验收。未新增付费 Provider 请求。
- GitHub 公开下载件的 SHA-256 与本轮验收原件一致，隔离副本再次通过认证、旧库迁移、字幕导入和 Whisper。十语字典逐键校验通过。Chrome 宿主未提供 DevTools 端点，浏览器布局矩阵没有通过记录。


### v0.21.3 长直播汇总恢复

运行中 v0.21.2 Build `355f7f374aaa` 的失败任务在 SQLite 在线隔离副本中确认：197 个已验证分段、33 个中间节点，汇总节点 34 位于第 3 层。51 次汇总请求由 33 次有效节点和 9 组截断及超长补答组成。通用格式修复已用过一次时，旧流程在定向压缩前提前退出；压缩回调还存在已验证字符串被当作对象二次校验的问题。历史 16 次重试包含 10 次实际补答和 6 次续跑计数。

在线隔离快照使用假 Provider 回放实际 197+33 节点。模拟 1,199 字符日文中间摘要触发一次定向压缩，共 11 次模拟请求，完整语音及融合任务完成，0 次分段请求。任务级模拟覆盖 10、41、60、103、136、197、300、600、1,000 段的截断后超长序列，九种均完成。该样本数量不用于估算真实 Provider 成功率。最终候选的相同快照模拟使用 4 次汇总及 5 次融合，略超旧字符目标但符合输入容量的摘要直接接受。

隔离 EXE（运行内容与发行构建一致，测试副本仅调整 Manifest）恢复指定真实 DeepSeek 任务。197/197 分段和 33/33 原有中间节点原样保留；原弹幕批次、弹幕报告、原始字幕、其他语音报告、画像、记忆任务及报告译文逐表摘要一致。累计新增 18 次请求（汇总试跑 12 次、融合 6 次），25,568 输入、16,757 输出 Token，估算 USD 0.0277788。最后一次继续仅发送 1 次融合请求；报告通过完整结构和证据校验。纯语音 91 个话题、846 条可用证据引用，综合报告 105 个话题、893 条可用引用。

隔离 Chrome 验证纯弹幕、纯语音和综合三视角，切换 0 次 POST。纯语音抽读覆盖开头、约 1/3、2/3 及末段，话题时间约 00:02:35–03:29:25，91 个题名无完全重复。任务语言为简体中文，抽读正文以简体中文为主，保留日文引语及名称，原字幕保持原文。该检查属于样本抽读。

最终候选源码标准进程隔离全量 1,447 通过、0 失败、2 跳过。发行 EXE 启动 11/11、帮助 14/14；字幕鉴权、迁移备份、导入冒烟通过。系统临时目录用于 Windows ACL 夹具。九种规模 × 17 种故障或正常序列，共 153 项任务级模拟与 9 个父测试，162/162 通过。117 项首次完成，9 项在模拟重启后自动完成，9 项按用例要求手动继续后完成。另有 9 项主动取消和 9 项耗尽预算，均按预期停止。排除这 18 项预期终止，首次完成 117/135，含模拟重启 126/135，手动继续占 9/135。8,551 次模拟请求中 99 次为重试（1.16%），每场景平均 55.89 次请求及 10,674 个夹具 Token。Token 为假 Provider 的固定回执。通过输入指纹断言无重复购买有效汇总节点。仅无效证据用例故意破坏一个分段缓存，触发重提取。

| 分段数 | 首次完成 | 最终完成 | 模拟请求 | 重试请求 | 夹具 Token |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 13 | 15 | 71 | 11 | 12672 |
| 41 | 13 | 15 | 161 | 11 | 29952 |
| 60 | 13 | 15 | 246 | 11 | 46272 |
| 103 | 13 | 15 | 387 | 11 | 73344 |
| 136 | 13 | 15 | 494 | 11 | 93888 |
| 197 | 13 | 15 | 689 | 11 | 131328 |
| 300 | 13 | 15 | 1041 | 11 | 198912 |
| 600 | 13 | 15 | 2061 | 11 | 394752 |
| 1000 | 13 | 15 | 3401 | 11 | 652032 |

各规模覆盖中间摘要轻微及严重超长、高层中间摘要超长、最终摘要超长、重复超长、字段压缩失败及节点拆分、JSON 失效、截断、证据、429、503、超时、取消、重启、历史续跑与预算耗尽。真实 Provider 仍为一场隔离案例。

## 2026-12-12 · v0.21.2 语音分析恢复

### 定向自动化

- `tests/unit/transcript-limits-repair.test.mjs` **7/7**：code point 长度边界、三级预算余量、600 字符日语摘要（新上限通过/旧 400 上限拒绝）、数组上限与顺序、相邻重复句、单字段定向压缩、`structuredResponse` 不再做第二次盲重试。
- `tests/integration/transcript-recovery.test.mjs` **2/2**：构造 41 个有效分段 + 5 个中间汇总的失败任务，恢复时只新增 1 次最终汇总请求，41/41 分段与 5 个汇总复用，600 字符摘要通过完整校验；崩溃中断任务自动恢复一次且只执行缺失节点。
- `tests/integration/transcripts.test.mjs` **11/11**：新增截断自动续跑、手动继续不重置请求预算、超限 cue 本地裁剪、重复无效证据停止；既有来源规划、融合、翻译、Whisper 与时间轴用例保留。
- `tests/unit/i18n.test.mjs` 预期叶子键更新为 **2,500**，十语键集/占位符一致。

### 真实失败场次（隔离副本）

- 数据：`ses_01M9JAGZ5HXD426HYNFA`，任务 `1cb1e1e4-327e-4790-ab99-f5fb7e529675`，数据库字节一致的副本；原任务 `failed`，已保存 41 段、5 个中间汇总、`SCHEMA_MAX_LENGTH summary` 诊断。
- 使用任务原配置 DeepSeek `deepseek-flash`（`aicfg_01M7AD13P82CF3EPZ344`），未改语言快照（`zh-CN`）、未重新识别音频、未重跑弹幕。
- 结果：`complete`；41/41 分段与 5 个中间汇总复用；最终汇总 1 次请求，统一报告融合 5 次请求，共 **6** 次；新增输入 **8,140** / 输出 **4,140** Token；估算新增 **USD 0.00741**（累计 USD 0.0753021，价格为本地估算非账单）。
- 报告：完整 Schema 校验通过；19 话题、13 氛围、13 讨论、10 回看，共 159 条引用全部 `available=true`、序号在字幕范围内、带真实媒体时间；摘要 342 字符（综合视角），纯语音摘要 701 字符；`currentSpeechRevision`/`savedSpeechSource` 均指向恢复任务，`sourcePlan.update=false`。
- 数据完整性：观众画像 256 条、记忆任务 0、场次 65、事件 61,035 与恢复前副本完全一致；`sessions.ai_status` 仍为 `imported`；未写入生产数据库。
- 未保存旧失败原始响应，因此无法逐字比较；结论基于 `part=-5` 的受控诊断、输出字节数和同任务复现。

### 全量与构建

- 单次 `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`：**1,435 passed / 1 failed / 2 skipped**（1,438 项，427.44 秒）。唯一失败 `api-auth.test.mjs` 的 `console-broker` 子进程被当前工作区沙箱以 `spawn EPERM` 拒绝；该文件在正常 Windows 进程权限下复跑 **15/15 passed**。没有行为断言失败。
- 发布 EXE：`dist/release-v0.21.2/LiveMemory.exe`，**159,436,800 B**，SHA-256 `d087779467d1d878619e1ba0c763adbd861a93f00bf8faaa8751fdeabe721e3d`，Build `355f7f374aaa`，源码提交 `653fc2f`，builtAt `2026-12-12T03:36:35.000Z`，`requireAdministrator`，286 assets / 78 required modules。
- `verify-exe` **11/11**（启动、SQLite、认证、十语、CLI、不可写目录、另一目录、复用已解压应用）；`verify-help-exe` **14/14**（修正自 v0.16 遗留的 Schema 16 断言为当前 Schema 18 后）；`verify-transcripts-exe` 通过（`buildId=355f7f374aaa`、`version=0.21.2`、认证、迁移备份、本地字幕导入）。
- **真实 EXE 恢复**：同一发布 EXE 的隔离副本（`tests/.tmp`）读取真实失败任务，先验证 `failed / 41 / 5`，调用 `/analyze` 后变为 `complete`：66 请求、151,175 输入、24,783 输出；语音摘要 702 字符，综合摘要 362 字符，话题 19/18，引用全部可用；事件、场次、画像、记忆任务计数与恢复前一致。使用原 DeepSeek 配置和 Credential Manager 中的原 Key，仅写隔离副本。
- **公开下载复核**：从 `v0.21.2-download-test.1` 重新下载 `LiveMemory.exe` 159,436,800 B，SHA-256 `d087779467d1d878619e1ba0c763adbd861a93f00bf8faaa8751fdeabe721e3d` 与本地一致；`SHA256SUMS.txt` 81 B，内容一致。GitHub 资产 API 的 `digest` 亦一致。

### 未完成 / 限制

- 未保存旧失败原始响应，无法逐字比较长度；结论基于字节数与同任务复现。
- 真实压缩路径仅 Mock 覆盖；未故意制造一次真实超长压缩付费请求。
- 生产数据库未写；运行中的 v0.21.1 需要安装新 EXE 后点一次“继续”，只有中断任务会自动恢复。
- 真实 Provider 只验证了原任务的 DeepSeek `deepseek-flash`；其他 Provider/模型未逐一付费复测。
- 真实人工 UAC、干净 Windows、十语真实浏览器布局矩阵与 Edge/Defender 下载信誉门禁仍未完成；不因本轮 AI 修复通过而降低发布标准。

## 2026-12-11 · v0.21.1 安全候选

- 使用已核对签名与 SHA-256 的 Node 24.24.0 运行完整回归（4 并发），1,428 项中 1,424 通过、2 跳过、2 失败，242.28 秒。两个失败发生在 Bilibili 合成凭据文件的删除及目录清理。从 v0.21.0 Tag 独立归档提取后，在同环境使用相同 Node 运行该文件，复现同样两项失败（4 通过、2 失败）。重试 Windows 用户临时目录时，工具环境拒绝创建测试目录。
- 运行 Build `0ac8c450e959` 原始字节的隔离副本，11/11 场景通过，涵盖当前账户启动、环回访问、SQLite 保留、十语资源和不可写目录诊断。独立语音检查验证授权、Schema 17→18 迁移及备份、本地字幕导入、Whisper 合成输入生成一条字幕。复核候选哈希无变化。
- 同源独立 staging 重建、GitHub 预发布重新下载 SHA-256 一致。Edge 信誉警告、Defender 原版复现和候选扫描结果见 [发布历史](../RELEASE_HISTORY.md)。

## 2026-12-10 · v0.21.0 正式源码

源码 `a692b1c` 在独立系统临时目录运行完整回归，共 1,427 项，1,425 通过、0 失败、2 跳过（两个需主动启用的 Windows Credential Manager 用例），耗时 413.78 秒。正式构建 Build `679b40d6e74e`，Manifest `requireAdministrator`。使用隔离 asInvoker 功能副本运行 11/11 检查，十语 CLI 10/10。语音专项验证环回会话授权、旧库迁移备份、本地字幕导入及内置 Whisper（3 条字幕）。yt-dlp 2026.10.26 的版本、上游摘要及程序摘要一致。

参考 dev.10 实际 Chrome 报告布局 60/60。本轮未发付费 AI 请求、未重跑历史样本。完整真实报告、无字幕长音轨、干净 Windows、人工 UAC 与 SmartScreen 尚待验收。发布后检查公开页面、Latest、远端 README、Tag 目标及两件重新下载的资产均通过。见 [发布历史](../RELEASE_HISTORY.md)。

## 2026-12-10 · dev.10 语音报告本地验证

语音组装、重试及字幕集成定向 27 通过。使用既有在线备份创建的隔离副本执行免费重组，A 复用 103 段，话题／氛围／讨论／回看／要点／证据引用为 45／29／17／25／0／321。B 复用 136 段，对应为 69／44／16／36／0／452。旧分段无独立详细要点。两场均未执行新增 AI 请求或媒体传输。回看数量下降已核实，主题覆盖和正文质量尚需逐项人工复核。

yt-dlp 上游对回放原始条目保留 `videoOffsetTimeMsec`，其直播兼容输出可根据采集时刻合成偏移，不能混用。场次 B 的公开元数据列出 `live_chat` JSON 轨道，首分片试取没有可用条目。完整轨道下载被自动审批拒绝，依据是仓库历史回放采集约束。两场均未取得可用于配对、测误或确定零点的回放记录。

A 重组后以关键词初筛仍未找到试吃主题，其他主题命中仅用于定位人工复核。真实 Chrome 读取 A 既有三视角与缓存，三个时区切换累计零分析 POST，模拟译文失败后继续通过。两场重组后复查录像跳转、旧综合保留和新版译文缺失状态。报告页面十语、双主题及 1,200／820／640 px 共 60 项布局检查通过。私有报告截图未作为验收产物保留。

首轮完整回归共 1,426 项，1,422 通过、2 失败、2 跳过。两项失败均位于 Bilibili 凭据测试，工作区临时目录的删除权限导致清除后状态残留或清理时报 `EPERM`。使用现有测试助手支持的独立系统临时目录重跑该文件，6/6 通过。

在独立系统临时目录重跑 `789084f` 的完整回归，1,424 通过、0 失败、2 跳过，耗时 442.55 秒。随后新增的语音响应修复由 28 项定向测试验证。

真实 DeepSeek `deepseek-flash` 抽样处理 A 的六个窗口及 B 的两个窗口，输出语言为简体中文。两窗口首次在 `sentiment` 数组类型校验失败，包含自动修复尝试。明确数组结构、支持验证合格的单对象后，两个窗口定点复验通过。共发出 12 次（2 次自动补发、2 次定点复验），Provider 返回 13,885 输入和 2,909 输出 Token。按峰时非缓存费率估算 USD 0.0076563，发送前累计预留 USD 0.04254。八个最终样本共 15 项话题、23 个话题要点、72 条证据引用。引用文本及时间与截取前保存的字幕一致。89 个生成字段中 23 个含连续日文假名，尚未确认全部是合理的名称或引用。旧语音、弹幕、融合及译文修订均未写入，未重新下载字幕或音频，也未运行 Whisper。提示修改后定向测试 28/28。

开发 EXE 来自 `789084f`，Build `8c78e36e1c8e`，162,104,832 字节，SHA-256 `4b779a84b659537966f5e51252b16127835bb651454d5bd3e2e0c5ba4cbdb0e2`。构建断言 Manifest 为 `requireAdministrator`，通过摘要校验的 Whisper 资产已嵌入。功能测试使用临时 asInvoker 副本，环回认证、旧库迁移备份、本地字幕导入通过，Whisper 对测试音频生成三条字幕。真实 UAC 和干净 Windows 待验。

包含真实抽样修复的后续开发 EXE 为 `dist/LiveMemory-0.21.0-dev.10-7d72a15.exe`，Build `47d9f31a08d9`，SHA-256 `8e34dd4085b2bfac737e9af14da0b151f6f960d26b776f169f5f414757884fce`，Manifest 仍由构建断言为 `requireAdministrator`。新版临时 asInvoker 副本复验环回认证、旧库迁移备份、本地字幕导入及 Whisper（三条字幕）通过。现有 yt-dlp 伴随组件摘要与代码固定值一致。

## 2026-12-10 · dev.9 直播报告

正式库通过 SQLite 在线只读备份检查。A 有 428 条统计弹幕、34 位观众和 3,101 条日语字幕，字幕覆盖录像 00:02:05–01:32:38。B 有 1,483 条统计弹幕、54 位观众和 4,005 条日语字幕，字幕覆盖 00:02:10–02:38:46。A 的 103 个结构化分段含 205 项话题、113 项情绪、17 项讨论和 174 项回看候选。B 的 136 段分别含 264、143、16、240 项。dev.6 的组装优先各取前后半场一项，将四类报告各压到两项，前端读取的是压缩后的结果。旧字幕分段中的日语描述被直接复制到报告，特别明显的是中文摘要与日语列表并存。

| 样本和视角 | 话题 | 氛围 | 讨论 | 回看 | 详细要点 | 证据引用 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A 弹幕原报告 | 14 | 9 | 0 | 6 | 49 | 111 |
| A 原语音 | 2 | 2 | 2 | 2 | 0 | 23 |
| A 本地重组语音 | 45 | 41 | 17 | 44 | 0 | 391 |
| A 原综合 | 14 | 9 | 2 | 8 | 42 | 134 |
| A 真实 DeepSeek 新综合 | 49 | 47 | 17 | 43 | 67 | 502 |
| B 弹幕原报告 | 10 | 6 | 0 | 5 | 29 | 70 |
| B 原语音 | 2 | 2 | 2 | 2 | 0 | 21 |
| B 本地重组语音 | 69 | 65 | 16 | 68 | 0 | 564 |

A 新综合含 8 个同时引用双方来源的话题、35 个仅语音话题和 6 个仅弹幕话题。语音话题引用覆盖 00:02:08–01:32:22。抽查服药、复古游戏难度、婚礼和八王子预告的对应字幕。试吃主题虽在已存知识里，验收修订未选入时间线。重组不改写旧分析语言，也不为无详细要点的旧分段补造内容。新提取语言和要点要求经模拟验证，真实测试全程复用分段。正式快照 B 没有当前综合报告，dev.7 隔离副本保留已验证的旧综合结果。

YouTube 公开归档检查重新返回两场的候选直播起止及自动字幕轨道，吻合旧快照。两场均有早于候选开播的弹幕，且没有可证实的录像零点或连续性锚点。实际 Chrome 验证三视角、原证据、录像跳转链接、缓存译文和十语双主题三宽度 60 项。珀斯、日本和悉尼分别显示 GMT+8、GMT+9、GMT+11。切换视角、缓存译文及切换时区零新增 POST。模拟 Provider 验证点击授权前零请求、授权后失败及继续后完成。

真实 DeepSeek 在 A 复用全部 103 个分段。首次验收达到 35 次发送时，测试请求门限保留了综合英文译文的 280/392 项。用户追加授权后，恰用三次请求、零重试补齐剩余 112 项。最终弹幕英文译文 105/105、语音 312/312、综合 392/392。两轮共实际发送 38 次，其中 5 次为重试或手动续接的补发。Provider 实报 45,579 输入和 29,693 输出 Token，按本地费率估算 USD 0.0493053。三种缓存复查均无新增请求。未用付费请求回放 B。

全量 1,421 通过、0 失败、2 跳过。新增关联拒绝和锚点投影检查后，独立单元 967 通过，HTTP 定向 5 通过，综合定向 42 通过。开发 EXE 为 `dist/LiveMemory-0.21.0-dev.9.exe`，Build `479306911a4f`，源码 `a56f6ac`，SHA-256 `6bfdadf99347924a8426c7d8809ab2d1e82046260dbe584297a83fb406649381`。Manifest 为 `requireAdministrator`。同 Build ID 的 asInvoker 测试 EXE 通过环回认证、旧库升级备份、字幕导入和内置 Whisper 验收，合成日语音频生成三条字幕。现有 yt-dlp 版本为 2026.10.26。人工 UAC、干净 Windows、真实长音轨回退待验。

## 2026-12-10：报告视角及重试

最终全量 1,421 通过、0 失败、2 跳过，共 1,423 项（195.25 秒）。独立单元组 965/965。集成组包含六次请求上限、保留并发成功分段与只补跑缺失分段的检查。

专项 23 通过。HTTP 模拟覆盖弹幕先行、语音先行与首次双来源。验证独立与融合摘要各自对应、读取 GET 零 Provider 请求。语音集成验证融合失败、取消、恢复和重做时的分段复用。重试专项覆盖首次成功、第 4/5 次自动重试、达到上限、临时 5xx、限流等待与取消、无应答超时、格式修复、余额不足及可用量统计。

实际 Chrome 使用指定场次的隔离 SQLite 快照，验证三个阅读视角、历史展开、报告后台刷新时保留所选视角，及切换期间零 POST 请求。最终同 Build ID 的 EXE 验收副本通过十语、1200/820/640px、明暗双主题共 60 项布局校验。模拟融合失败与重试等待，验证任务区域即时反馈。纯语音视角无观众画像。正式数据目录未参与写入，端口 47800 的 dev.7 实例继续运行。

打包产物为 `dist/LiveMemory-0.21.0-dev.8.exe`，Build `dd92b48b9471`，源码 `9fa6dd2`，Manifest `requireAdministrator`。SHA-256 `d773072065f32dfc3d17c95a25365b2a4015644d7f57e73218697a394d18d16a` 已与同目录校验文件比对。以同 Build ID 的 asInvoker 副本复核版本、启动、鉴权、升级备份、字幕导入与内置 Whisper。合成日语音轨生成 1 条字幕。配套 yt-dlp 可运行，版本 2026.10.26。本轮未重新下载真实字幕和长音轨，也未进行人工 UAC 或干净 Windows 验收。


## 2026-12-09 · 双来源增量更新 0.21.0-dev.7

- 现场 SQLite 只读在线备份通过 quick_check。目标场次 1,483 条弹幕、54 个观众、4,005 条字幕。首次弹幕聚合成功，后续融合收到 HTTP 400。后续两次启动创建或继续了另一份弹幕任务，最后一次在语音分段阶段取消，留下 4 段。
- 隔离副本用真实 DeepSeek 复用完整双来源知识。一次请求，1,216 输入、646 输出 Token，按峰时费率估算 0.00114 美元。当前修订切换，两条话题同时引用字幕和弹幕。情绪和回看模块保留双方分别有证据的条目，讨论模块明确仅来自主播的自述。语音源、弹幕表、长期画像及记忆任务快照一致。
- 隔离 HTTP 集成模拟验证先弹幕后语音、先语音后弹幕、首次同时选择，检查请求顺序、当前报告指针与长期画像快照。
- 最终 Windows EXE 0.21.0-dev.7，Build f0565a7e0b48，源码 87ba19c，SHA-256 9718cd0e22312b0e02825dd9ca80abcfc266667998bc5c52d08cbf8ebee058fd，Manifest requireAdministrator。Whisper 和模型内置。Chrome 使用同构建的 asInvoker 验收副本，重放真实保存修订的后台完成状态，验证主报告无导航自动刷新、两项来源和独立范围。十语三宽度 30/30，简中明暗三宽度 6/6。人工 UAC 与干净 Windows 未验收。
- 最终完整回归：1,413 通过，0 失败，2 跳过（共 1,415，168.24 秒）。测试使用项目已有的系统临时目录选项。跳过的两项是默认不启用的真实 Windows Credential Manager 测试。
- 使用系统临时目录复跑全部单元测试 957/957，两个在受管工作区触发 Windows ACL 问题的 Bilibili 凭据测试通过。
- 定向测试 30/30。包含来源计划、过期原文、重启后复用、语言快照、融合失败保留旧报告、十语 2,476 键及 60–1,000 段有界归并。

## 2026-12-09 · 长直播分层归并 0.21.0-dev.6

- 现场证据和 60/136 段对照见 [开发记录](../../log/2026/12/2026-12-09-long-transcript-recovery.md)。通过活动实例定位运行库，SQLite 只读在线备份，快照通过 quick_check。
- 真实 DeepSeek 完成原 136 段任务，复用 136 个分段和 12 个旧归并。新增 15 个有效摘要节点，共发出 18 次请求，其中一次自动纠错。统计到 9,764 输入及 2,331 输出 Token，最后一个请求为 265 输入及 86 输出 Token。四类各两条，原始字幕引用与时间合法，长期记忆与原始分段的比对一致。
- 源码定向 29/29，含 60、136、300、600、1,000 段模拟摘要树。检查节点输入上限、终止、取消后重建执行并复用成功节点，以及原证据和时间覆盖。同任务恢复、既有报告保留、融合及长期画像隔离由集成测试覆盖。没有向真实 Provider 发送模拟样本。
- 完整回归 1,409 通过、2 失败、2 跳过（共 1,413，427.37 秒）。单元单独运行 955 通过、2 失败。两项 Bilibili 凭据夹具失败与 dev.4 隔离基线及 dev.5 完整回归相同，分别是清除后的状态断言和临时目录清理 EPERM。
- 实际 Chrome（隔离配置、打包的 asInvoker 测试副本）验证旧取消状态、136/136、恢复扣费确认和取消。新统一报告共有六个区块，字幕证据可展开，首条时间 00:04:42，1200px 无横向溢出。发布形态的 UAC 交互与干净 Windows 仍待人工验收。
- 构建 D:/LiveMemory/dist/LiveMemory-0.21.0-dev.6.exe，Build 93889b56da72，源码 7432607，SHA-256 fff8f43e45c3d5fcc9deea6c7c4d49afbe1fb9e9ffeeaa5f6f1e68bad8a668b8，Manifest requireAdministrator。Whisper 和模型内置，同目录保留既有 yt-dlp.exe 与 dev.5、正式版。

## 2026-12-09 · 真实语音失败恢复 0.21.0-dev.5

- 现场 Schema 18 快照通过 SQLite quick_check。目标场次的唯一任务三次在不同分段停下，未生成旧报告。前两段有各自的有效字幕证据，恢复时没有再发送。旧版第 3 段重放返回 HTTP 200、stop，校验定位 `topics[0].cues` 超过四条。
- 试跑在 16 次自动重试上限时保留 57/60 个已验证分段。继续同一任务后保存完整 60/60 段、23 个归并结果及简中统一报告。报告四类各有两条，引用保留录像相对时间。全部长期画像与记忆任务记录逐行一致。正式构建的每运行上限提高至 32，保持每节点最多一次自动重试。
- 本次真实 DeepSeek 为重放 1 次及恢复 112 次，其中恢复自动重试 30 次。按 Provider 用量汇总为输入 298,694 Token（命中 94,080），输出 50,537 Token。按当时非峰时公开价推算 0.0613 美元，未取得账户最终账单。按峰时计算为 0.1226 美元。
- 3,101 条日语字幕对照场次仍保留轨道和已完成的旧版摘要。旧摘要不具有结构化证据，继续作为历史可读，未再次付费。
- 定向回归 30/30，覆盖现场错误形状、自动纠错、重复失败、同任务继续、跨服务重建、双来源融合及长期画像隔离。Chrome 核对目标任务原失败卡片、2/60 分段、继续扣费确认和取消，以及真实报告的六个区块和可展开字幕时间。
- 最终 EXE Build `96273c00ae6f`，Manifest `requireAdministrator`。隔离测试副本验证环回鉴权、Schema 17→18 的备份与迁移、字幕导入去重及本地 Whisper 日语样本（一条字幕）。未重跑真实录像下载或长音轨转录，人工 UAC 与干净 Windows 待验。
- 完整回归两轮均为 1,403 通过、2 失败、2 跳过。两条 Bilibili 凭据夹具涉及清除状态断言与临时目录 `EPERM`，在未改动的 dev.4 提交 `1242013` 隔离复测同样失败。未改动该平台代码。

## 2026-12-09 · 单场统一报告 0.21.0-dev.4

- 新版本沿用 Schema 18。0.21.0-dev.3 的语音摘要、历史任务和分段继续保留。读取旧弹幕报告无需生成新数据。
- 已对目标 Session 的既有 SQLite 快照做只读检查并用 SQLite Backup 再复制，副本 quick_check 正常，字幕为日语共 3,101 条。该快照没有相应的已保存弹幕报告，联合浏览器验收在副本上补入模拟弹幕报告。该验收使用真实字幕和模拟 Provider，发生 56 次模拟请求及 0 次实际请求。
- 定向测试覆盖原语字幕证据、语音先行后追加弹幕、融合截断、保留已有报告、恢复只执行融合、显式重做语音并保留弹幕版本、长期画像隔离、Schema 16 备份后升级到 18。
- Chrome 启动隔离开发版验证当前统一报告、两种来源、语种分离和移除本场画像。真实付费 Provider、逐语言浏览器矩阵及人工 UAC 待验。
- 完整回归共 1,406 项，1,402 通过、2 跳过、2 项在回收 Bilibili 凭据测试临时目录时因 Windows EPERM 失败。改用隔离系统临时目录复测该文件，6/6 通过。最终提交的定向回归 40/40。


## 2026-12-09 · 0.21.0-dev.3 真实历史直播故障

- 正式数据只读取拷贝，隔离副本 `quick_check` 通过。两条失败记录分别持久化 10/103、88/103 个初始分段，并指向同一份 3,101 条日语自动字幕。旧实现仅写失败状态，无法从旧记录还原具体异常或区分两次提交的来源。
- 真实 DeepSeek 继续已有 88 段任务，15 个缺失初始分段全部成功。首次汇总返回 HTTP 200 和 `finish_reason=length`，任务记录为 `TRANSCRIPT_OUTPUT_LIMIT`、`merge`、第 104 段。修复后从 103 段开始，只发出 15 次汇总请求，完整报告已保存。两次共 31 个请求、56,526 输入和 4,498 输出 tokens。按本机单价未扣缓存折算约 USD 0.0224。
- Windows Build `5ae810853c3e` 的隔离测试副本通过 Schema 17→18 备份、鉴权、字幕缓存和真实字幕/音轨传输。真实字幕 3,101 条，独立音轨 34,514,915 B。完整长音轨识别、本机人工 UAC 和干净 Windows 环境仍待验收。
- 隔离 Chrome 显示了实际生成的报告。受控失败卡片在简体中文和英文中显示 AI 分段、认证原因、已保存的结果数及继续按钮。内置 Whisper 使用短日语 WAV 生成一条字幕。
- 完整回归 1,403 通过、0 失败、2 跳过。两个跳过项均为独立 Windows Credential Manager 实机专项。十套字典的 2,461 个叶子键与占位符门禁通过。

## 2026-12-09 · AI 分析中心语音整合

- Chrome 使用隔离数据与模拟文本服务验证历史跳转、两项皆未选时禁用、仅弹幕、追加语音、联合分析以及复用已保存字幕。模拟归档处理中后重试，并使用本地测试音频与模拟 Whisper 验证转录交接。
- 字典门禁检查十语言 2,457 个叶子键。专项覆盖原语选择、Schema 16→17、既有任务及报告、B/C 画像与长期记忆隔离，以及成功识别分段复用。
- Windows 原生完整回归 1,402 通过、0 失败、2 跳过，278.83 秒。最终归档回退调整后的字幕与国际化专项 20/20。
- Chrome 实际检查简中、日语、英语及明暗主题，确认历史详情移除技术面板，非 YouTube 场次显示原有弹幕流程。
- 计划交付的 EXE 为 Build `c75d3453c372`，校验 `requireAdministrator` Manifest；隔离自动化副本通过环回鉴权、Schema 16 快照与 Schema 17 迁移、缓存去重，以及已获准的 15 秒音频的内置 Whisper 离线转录（3 条）。正式 v0.20.0 恢复副本 SHA-256 与原正式文件一致。
- 真实人工字幕、无字幕、延迟归档和完整长音轨仍待验。人工 UAC 与干净 Windows 待验。
## 2026-12-09：YouTube 字幕开发版验收

- 源码门禁覆盖迁移前副本校验、旧 Session/原始 chat、跨 Session 字幕拒绝，A 流程保持原入口。B 输入没有弹幕，C 有原始字幕及弹幕，同时拒绝包含画像字段的输出，画像/记忆与原 Session 逐项比对。
- 专项覆盖上传去重和 WebVTT 时标、429 停止、媒体误差与主题降级、分窗预算以及识别中断后复用成功片段。十份字典各 2,469 叶子键，门禁检查键集、占位符和本地化。
- 真实素材由用户授权。yt-dlp 2026.10.26 匿名取日语原语自动 WebVTT 558,004 B，3,101 条非空，时间 125.639–5,558.399 s。独立 AAC 34,514,915 B，FFmpeg 全段 1:34:20.14 解码，无视频。youtube-transcript-api 1.2.6 同场得到 1,718 条，覆盖时间相同。仅普通观看页原语 timedtext URL 返回 HTTP 200 空响应，作为失败路径保留。
- 真实人工字幕、真实无字幕条件、归档延迟和完整长音轨 ASR 待覆盖，测试发现轨道或模拟失败均不置为实证。具体使用见 [字幕开发版](../guide/YOUTUBE_TRANSCRIPTS.md)。

## 2026-12-09：YouTube 历史字幕 S1.2

- 独立 Node 原型 5/5。覆盖自动/非 ASR 轨道分类、本地 WebVTT 原文和毫秒/小时级时标、重叠、未对齐降级及非法区间拒绝。
- 正式数据只读快照 `quick_check=ok`，15/15 恢复 ID。八场匿名观看页 HTTP 200 且报告归档、自动轨和候选独立音频，覆盖已有/未有 AI 报告和 46 分 50 秒至 4 小时 15 分 41 秒元数据。长录像传输、真实字幕 cue、人工轨和无字幕样本独立音频下载仍待验证。
- FFmpeg 7.1 受控合成素材抽取及解码成功，输出仅 AAC。八场真实对齐均未校准；后续需配对地面真值、带裁剪素材和无锚数据。
- 现有全量回归 1,396 通过、0 失败、2 跳过（CredMan opt-in），358.50 秒。首次沙箱运行出现文件清理和运行环境故障；使用系统临时目录及普通 Windows 执行权限复跑通过。
- 下一阶段矩阵覆盖权限/删除/处理、有界退避、缓存复用、长场预算、各模式追加和重跑，以及主播提及观众后 B/C 无画像/记忆写入。见 [S1.2](../archive/LIVE_AUDIO_S12.md) 和 [S2–S10 门禁](../ROADMAP.md)。

## v0.20.0 正式验收（2026-12-08）

全量 1,396 通过、0 失败、2 跳过（共 1,398，516.39 秒）。单元 951/951（36.94 秒），集成 445 通过、2 跳过。另行启用的真实 Credential Manager 2/2。 正式 EXE 验收：Provider 29/29、记忆与翻译 11/11、帮助 14/14、控制台认证 13/13、备份恢复 13/13、CLI 十语 10/10。 浏览器正式 EXE 矩阵首轮 439/440，单次简中 820px 帮助页仍在初始化，目标帮助页按原断言等待页面就绪后复测 3/3；设置页十语三宽度明暗专项 80/80。 资产复核与未验证项见 [发布历史](../RELEASE_HISTORY.md)。

## 2026-12-08：v0.19.5 正式发布验收

- 全量默认跳过的两个 Windows Credential Manager 实机用例另外显式启用，2/2 通过。
- 正式单进程全量 1353 项。全量 1351 通过、0 失败、2 跳过。 首轮并行的一例 YouTube 计时失败，在旧基线和发布分支各重跑三次均通过，正式单进程亦通过。
- 播主搜索夹具固定在保留窗口内，保留原始查询断言。AI 大体积验证采样集中在证据映射与事件读库，两处做单次校验内缓存，逐条结果、证据规则和原 5 秒门限保持。最终全量的两项均通过。
- Windows EXE 授权 13/13。真实凭据升级让 v0.19.4 保存唯一模拟凭据，v0.19.5 保留配置和引用，并实际以该密钥通过本机模拟 Provider 认证。测试凭据清理成功，未用真实服务或生产数据。Chrome 154 隔离配置关闭浏览器进程并重新启动后恢复授权。
- 正式资产上传后重新下载并与本地比较字节数和 SHA-256，见 RELEASE_HISTORY。

## 2026-12-08：v0.19.5 授权回归

- 使用受控时钟验证无请求经过 8、31、91、366、401、3650 天后的服务端授权。
- 使用独立数据目录、环回随机端口和 DPAPI，验证重复启动授权、Cookie 缺失、SSE 重连、旧标签和连续编号事件。
- Windows EXE 自动化使用隔离目录与测试专用 asInvoker 副本。正式产物的 Manifest 单独核验；真实双击 UAC、物理睡眠及干净 Windows 结果单独记录。
- 首轮全量 1,353 项，1,345 通过、6 失败、2 跳过。编译识别链接式 worktree 与字典计数问题已修正，专项 46/46 通过。两项 Bilibili 凭据文件试验在框架支持的系统临时目录重跑通过（6/6）。未将这些专项重跑计为全量通过。
- 尚余两项在原基线也失败的断言：AI 大体积导入验证超过 5 秒，本次测到 8.3–9.9 秒，原基线同一用例 10.4 秒；直播身份 HTTP 用例全局观众检索未返回预期观众。未改动相关产品代码或断言。
- Chrome 154 实测了 Cookie 属性、冻结后恢复与重载、从持久 Cookie 重新建立浏览器会话、网络恢复与 SSE 重连。最终 EXE 上清除站点 Cookie 后成功重新授权，写入进程 PID 未变化。视觉矩阵完成中日语各 38 次页面加载后停止，全部十语键集及占位符自动校验通过。真实关闭浏览器后从磁盘恢复、物理 Windows 睡眠、交互 UAC 和干净 Windows 未完整验收。
- 最终 Windows EXE 授权验收 13/13，包括两次启动间 PID 不变、旧标签仍授权、重启后旧凭证拒绝、跨站和匿名请求拒绝。采用测试专用 asInvoker 副本，发布候选 Manifest 本身验证为 requireAdministrator。
- 旧 v0.19.4 EXE 创建的隔离数据库由最终 v0.19.5 EXE 正常打开，同一场次、4 条消息和深色设置保留。包含模拟 Provider 凭据的升级脚本超时，该部分未验收。没有读取生产凭据或写入生产库。

## 2026-12-08：Chrome 语音识别 S1.1

- 真实 Chrome 154 / Windows x64 以本地 FLEURS 音轨和站点麦克风拒绝对照。先分云端、本地、Live Caption 三条路线判定门禁。严格硬件对照要求停用 USB 麦克风后重跑；当前账号尝试禁用被拒。Chrome for Testing 158 下载成功但启动失败，待当前稳定版桌面复测。
- 正式接入前按语言跑同一 S1 参考文本、静音与长停顿、15/30/60 秒分段、带时标长音频、后台/休眠/关闭/崩溃恢复。云端另测短时断网、超时、服务结束、配额条件、重复抑制、网络字节；本地包安装后先确认云端断网负对照。所有成功与缺失结果均须保留。
- 运行记录、资源口径、准确率及未覆盖项见 [S1.1 实测](../archive/LIVE_AUDIO_S1.md#本机实测与选型)。S1 Python 原型在普通 Windows 临时目录回归 6/6。Node 全量 1,347 通过、1 失败、2 跳过，共 1,350。失败为既有 `broadcaster-identity.test.mjs:359` 中固定日期 YouTube 观众被保留规则清理，S1 已记录同一失败。正式产品代码和原断言均维持原状。

## 2026-12-08：直播音频 S1

- Python 独立原型 6/6。Windows N97 上两引擎 × base/tiny × 9 条合法公开语料，36 次 CPU 转录；另实测 AAC/M4A、MP3、Opus/WebM、静音、混语、195 秒及分段偏移、损坏音频、取消和精简 Windows CPU 组件。见 [S1 复现与结果](../archive/LIVE_AUDIO_S1.md)。
- 无回环限制、仓库临时目录的既有全量基线 1,345 pass / 3 fail / 2 skip。回环 + 独立系统临时目录复测 S0 凭据与 YouTube 共 14/14。第三个既有失败是敏感日期的主播搜索，独立运行墙钟失败、固定 11 月初时钟后通过。既有生产代码和测试均未修改。
- 本轮无平台录制或真实 Provider 请求，未构建正式 LiveMemory EXE。识别独立于正式程序。实际误差和环境限制见专题报告。

## 2026-12-08：直播音频 S0

- Node v24.22.3，build-info、Manifest、i18n、AI/报告翻译迁移、平台历史状态迁移与恢复专项 29/29。内存 SQLite Schema 16 迁移和分段 PTS 重置时间锚断言通过。
- 全量单进程基线在受限环境出现失败，停在用例输出，未得到完整汇总。以 `--test-force-exit` 独立重跑 Bilibili Cookie 与 YouTube 匿名采集测试，4 pass / 10 fail。复测明确出现 loopback `connect EACCES` 和测试临时目录清理 `EPERM`，另有 Cookie 状态断言失败；全量基线未通过验收。
- 本轮没有可用的媒体/ASR 二进制与授权直播样本。未进行实际音频采集、ASR、付费 Provider 请求或新 EXE 测试。性能和分站门禁见 [语音专题](../archive/LIVE_AUDIO_RESEARCH.md)。


## 2026-11-24：v0.19.4 发布门禁与资产复核

发布前 build-info / pe-manifest / i18n **19/19**；运行时源码未变，复用全量 1,348 pass / 0 fail / 2 skip 与 EXE 89/89。正式 Release 456754532 两资产上传 digest、重新公开下载的大小/哈希、正文与 Tag 文件一致、latest 以及旧版本保留均通过。未重新调用付费 AI；人工项边界见发布说明及 STATUS §0.69。

## 2026-11-24：v0.19.4 完整翻译生命周期

- 新增 3 项集成：跨场完整键 12 项可复用（先复现旧过滤缺失）及严禁读取 events/画像/证据/任务覆盖率；多批次失败+pending、缓存基线计数、重启补齐、尾批及零重复；interrupted 剩余数保持。
- 既有集成按明确产品决定验证“不请求实时画像”，旧画像译文的只读安全映射仍保留。十语提示文案同步，字典仍 2,390 键。
- 实际报告只读：149/149 缓存实际映射、报告 72/72 complete、missing 0 / failed 0，零 API、零用户写入。
- 真实 DeepSeek 3 次合成完整生命周期：空缓存 2 批完成、数据库重开补末项 1 次、再次重开零请求；552 input / 50 output，无用户数据，源表 hash 不变。不是 EXE 内真实付费验收。
- 完整回归 **1,348 passed / 0 failed / 2 skipped**（1,350 总计，344,365.0507 ms）；skip 为默认关闭的 opt-in 真实 CredMan。构建输出选项随后仅补跑 Manifest 专项 **2/2**，运行时代码未再改。

最终 EXE **89/89**：启动 11、十语帮助 14、凭据保存 24、备份迁移 13、AI 用量/恢复 16、翻译完整生命周期 11。新增跨场缓存零请求与实际 EXE 重启后报告仍 complete；凭据测试随机 target 均清理。Manifest **requireAdministrator**；功能自动化使用相同 Build 的 asInvoker 副本，不代表人工 UAC/干净账户验收。真实 API 为生产服务合成样本，EXE 使用本地模拟 Provider，二者明确区分。

交付文件 `D:\LiveMemory\dist\LiveMemory-v0.19.4.exe`，**99,856,384 B**；Build **`3ada1d72c57a`**；构建源码 **`818662d4cbe5c7b127eeffad5e6a689657b6cc5b`**（核心修复 `1d48965`）；builtAt `2026-11-24T11:17:27.347Z`；258 assets / 72 required modules；SHA-256 `db32a085afd02d0854e400b36927d97735a4f4e74fb4e612ba14dab2d45294c4`。校验文件为 `dist/SHA256SUMS-v0.19.4.txt`。旧 EXE 正在运行导致默认输出 EBUSY，未终止用户进程，改为独立版本文件。

## 2026-11-24：v0.19.3 报告翻译真实故障专项

- 新增 `translation-protocol.test.mjs`：19 项，覆盖 JSON/Markdown/BOM/数组/ID 映射/字符串包装、单段纯文本、重复/未知 ID、部分闭合恢复、无效字段、空内容/结构分类、预算、Provider 能力、隐私诊断及明确负能力。
- `ai-report-translation.test.mjs` 新增 6 项：截断只保留完整条目/局部重试、多块协议错误立即停止、推理-only、格式拒绝一次回退、重启仅补缺失、Anthropic 文本块。另补失败且有 pending 时的状态断言。既有原报告/证据/画像不变、缓存、十语与记忆独立性测试继续运行。
- 专项冻结运行 34/34（19 协议 + 15 报告集成；十语翻译另随全量通过）；其他 i18n/缓存/UI 专项也通过；新增第 19 项保留单一 JSON 外层说明文字兼容、拒绝两个竞争对象。完整回归 **1,345 passed / 0 failed / 2 skipped**，1,347 总计、359,120.0242 ms；最终 EXE **87/87**：启动 11、帮助 14、凭据保存 24、备份迁移 13、AI Token/恢复 16、翻译恢复 9；只使用隔离数据与本地模拟 Provider。凭据验收首次并行运行遇到 5 秒超时，单独重测同一 EXE 后 24/24，无断言/源码修改；随机测试凭据已清理。自动化使用同 Build 的 asInvoker 功能副本，不代表人工 UAC/干净 Windows 或 EXE 内真实付费请求验收。
- 真实 DeepSeek：授权 3/3 已用完，两次合成基线成功；最后一次指定失败报告字段 40/40、新预算 4,719、实际 output 1,276，stop。原失败 raw/finish_reason 未保存，不能声称历史包已还原；只读真实库，不写回缓存。

## 2026-11-24：P55 乱序记忆与报告翻译回归

- 新增 `tests/integration/memory-temporal.test.mjs` 23 项：六排列、正倒序状态历史、弱证据、同 event 跨 job、过期 target 重合并、旧时间兼容、purged/unknown 时间、版本去重、三场历史链、重复证据状态保护及事务回滚。
- 翻译新增独立记忆失败/缓存无需凭据/非法参数回归；失败原因与 unknown usage 精确断言。既有日语→简中、其他语言、旧 Schema、部分重试、缓存版本、十语言集成继续执行。
- `scripts/verify-memory-translation-exe.mjs --baseline` 在旧 v0.19.1 EXE 实测 ERR_INVALID_ARG_TYPE；默认模式在新 EXE 验证 7 项（模拟本地 Provider，非真实付费）：记忆失败恢复、401 原因、日→中、缓存、原文、只补 memory、运行身份。随机真实 CredMan 测试凭据自动清理；LOCALAPPDATA/TEMP/data-dir 隔离。
- 首轮开发中全量 1,298 pass / 11 fail / 2 skip，保留记录，不作为最终通过。修正逻辑与协议/文案快照后重跑；受管工作区继承 Deny DELETE_CHILD 导致 Cookie 清理断言失败，LIVEMEMORY_TEST_TMP_ROOT 使用独立 OS temp 后原断言 6/6 通过。
- 最终冻结源码：**1,319 passed / 0 failed / 2 skipped**，1,321 总计、358,961.7754 ms。最终 EXE **85/85**（11 启动/14 帮助/24 凭据/13 备份恢复/16 AI 断点/7 本轮专项），Build `5e9388a8ddb9`，细节见 STATUS §0.66。真实 Provider、UAC/干净环境、真实浏览器十语矩阵未执行。


> **本文件是测试策略与历史结果记录，不是当前状态的唯一来源。** 当前版本的测试数量、
> 发布验收与未完成项以 `docs/STATUS.md` §0 为准；发布证据以 `docs/RELEASE_HISTORY.md` 为准。
> 下列章节按时间保留，其中的版本号、键数、EXE Build ID 只代表当时那次运行。

## 1. 策略

| 层级 | 目的 | 位置 |
| --- | --- | --- |
| 单元测试 | 纯逻辑：语言、主题、金额、事件、Emoji/表情、去重、时间、分桶、ZIP、设置、锁、参数、数据目录、主播身份、语言控件 | `tests/unit/` |
| 集成测试 | 迁移、落库与聚合、HTTP API、安全校验、SSE、分析包、目录迁移/回滚、清空/出厂、多主播范围 | `tests/integration/` |
| 启动冒烟 | 启动器真实启动、单实例、命令行十语、EXE | 手工 + `scripts/` |
| UI 验证 | 三主题、十语言、响应式、Header 语言、数据管理、主播范围、多直播标签、Top 100、历史搜索/归档/停止/删除、AI 五步入口/请求统计/报告 | 手工 + 无头 Chrome/Edge 截图 + `scripts/verify-live-ui.mjs` / `verify-history-ui.mjs` / `verify-ai-ui.mjs` |
| 打包 EXE | 真实 v6→v8 升级、搜索、归档、停止、删除、重启保持；AI 单入口与报告只读 | `scripts/verify-exe-history.mjs` / `verify-exe-ai.mjs` |
| 真实平台 | Bilibili 真实直播事件与表情元数据；YouTube 公开网页真实采样；v0.6.0 真实多场并发 | 已采样（见第 9/11/13 节）；v0.8.0 未新增 |
| 可移植备份 | 在线快照、格式/校验、ZIP 安全、事务化恢复、崩溃回滚、跨目录迁移 | `tests/unit/backup-format.test.mjs`、`tests/unit/backup-ui.test.mjs`、`tests/integration/backup-restore.test.mjs`、`scripts/verify-p0-2-exe.mjs` |

## 2. 运行方式

```bat
node --test tests/unit tests/integration
```

受限环境（禁止子进程，如某些沙箱）使用单进程模式：

```bat
node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
```

测试通过 `tests/helpers/temp-dir.mjs` 在 `tests/.tmp/` 下创建隔离数据目录，绝不触碰真实用户数据。API 集成测试使用 `port: 0`（系统分配端口）；位置记录/备份目录通过 `LIVE_MEMORY_LOCATION_DIR` / `LIVE_MEMORY_BACKUP_DIR` 指向临时目录。

## 2.0-PROVIDER-SAVE AI Provider 配置保存可靠性（2026-11-18，未发布）

隔离数据目录 + 真实本地 HTTP 路由；Provider 出站 `fetch` 在保存场景中替换为“一调用即失败”。
新增 `tests/helpers/faulty-fs.mjs` 注入 EACCES/EBUSY，不修改真实文件权限。

| 场景 | 测试 |
| --- | --- |
| 全新安装、无配置 | integration：providers 8 个 / configs 空 / loadState 正常 |
| 已有有效配置、API Key 更新、重启保留 | unit + integration |
| 无效/不完整配置、空 credentialReference、旧字段 | unit + integration |
| 旧版本升级、Base URL 尾斜杠/大小写/默认端口 | unit + integration |
| OpenCode → DeepSeek（无/有新 Key） | integration |
| DeepSeek → 自定义 Provider | integration |
| 凭据文件不可写（EACCES） | unit + integration，旧 Key 保留 |
| 配置文件锁定（EBUSY） | unit + integration，原配置保留 |
| 网络断开但格式合法 | integration：保存期间 0 次 fetch |
| 保存失败后重试、失败回滚 | unit + integration |
| 损坏凭据库/每安装密钥不覆盖 | unit：原文件字节不变 |
| 损坏 Provider 配置保留备份并报告 | unit + integration |
| 自定义 OpenCode 会话头 / 任意主机不发 | unit |
| 十语具体错误键 | i18n 门禁 + 英文残留门禁 |

运行：

```bat
node --test --test-isolation=none "tests/unit/provider-config-save.test.mjs" "tests/integration/provider-config-save.test.mjs"
```

结果（2026-11-18）：新增 unit **14 passed**、integration **13 passed**；全量 **871 unit +
398 integration = 1,269 passed / 0 failed / 0 skipped**；Windows EXE
`verify-provider-save-exe` **14/14**。

## 2.0-CREDMAN Windows Credential Manager 凭据（2026-11-18，补丁候选）

隔离数据目录 + 注入式后端覆盖保存/迁移/错误；真实 CredMan 测试默认 skip，显式 opt-in 后使用
随机 target 并自动清理；EXE 测试使用真实 Credential Manager，测试结束清理全部测试引用。

| 场景 | 测试 |
| --- | --- |
| 全新安装保存；不创建 `ai-keys.json` | unit + integration + EXE |
| 旧 AES 凭据自动迁移、读回校验、旧文件字节不变 | unit + integration + EXE |
| 多 Provider 独立保存、切换、重启后保留 | unit + integration + EXE |
| 修改/删除 Key 与删除 Provider 清理 vault | unit + integration + EXE |
| 保存失败回滚（新引用/同引用/配置保存失败） | unit + integration |
| 旧凭据库损坏/密钥不可读，不覆盖且新 Key 可保存 | unit + integration + EXE |
| Credential Manager 不可用/拒绝访问的错误分类 | unit + integration（注入后端） |
| 大 Key 分块、旧块清理、损坏分块 | unit |
| Key 不在 argv/env；固定脚本无明文回退 | unit |
| `{path}`/`{code}` 占位符替换 | integration + UI 单测 |
| 真实 CredMan 保存/读取/更新/分块/删除/迁移 | opt-in integration **2/2** |
| 真实 EXE 重启后持久化、迁移、损坏旧库、删除清理 | `verify-provider-save-exe` **24/24** |
| 不同 Windows 账户 / 整机重启 / 组策略禁用 | **未执行**（需人工环境；文档说明） |

运行：

```bat
node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"

:: 真实 CredMan（会写随机测试 target，finally 清理）
set LIVE_MEMORY_TEST_REAL_CREDMAN=1
node --test --test-isolation=none tests/integration/windows-credential-manager.test.mjs

:: 真实 EXE
node scripts/build-windows.mjs
node scripts/verify-provider-save-exe.mjs
```

结果（2026-11-18）：unit **889 passed / 0 failed / 0 skipped**（最终复跑 24,925 ms）；
integration **405 passed / 0 failed / 2 skipped**（最终复跑 359,924 ms；skip 为 opt-in CredMan）；
真实 CredMan **2/2**；`verify-provider-save-exe` **24/24**；十语 **2,379** 键门禁通过。
同一最终 EXE 的回归：`verify-exe` **11/11**、`verify-help-exe` **14/14**、
`verify-ai-token-exe` **16/16**。本机测试会话为低完整性，`verify-exe` 首次直接用真实
`%LOCALAPPDATA%` 时 Bootstrap 被 ACL 拒绝（环境限制）；把 `LOCALAPPDATA`/`TEMP` 指向
`tests/.tmp` 可写目录后通过。该调整只影响测试宿主，不修改产品代码。

## 2.0-V015 v0.15.0 发布回归（2026-11-17）

发布状态为 `main` 上 `0.15.0` 的提交，使用受限环境的单进程模式运行。

### 2.0-V015.1 自动化

| 运行 | 结果 |
| --- | --- |
| 全量单元 + 集成 `--test-isolation=none` | **747 unit + 355 integration = 1102 passed / 0 failed / 0 skipped**（`--test-isolation=none`，合计 292,904 ms；单元单独 747 passed / 13,754 ms） |
| 十语言字典门禁（`tests/unit/i18n.test.mjs`） | 10 份 × **2,271** 键（v0.15.0 实际值）；缺失 0 / 多余 0 / 占位符差异 0 / 空值 0 |
| 十语言注册表与 Schema 门禁 | `locale-registry` 与 `ai-prompt-locales` 通过；三个 Schema `locale.enum` = 10 |
| 国际化关键集成 | `ai-i18n-locales` 4/4、`ai-i18n-translation` 全部通过 |

### 2.0-V015.2 Windows EXE

| 运行 | 结果 |
| --- | --- |
| `node scripts/build-windows.mjs` | Build ID `945bee868455`、`99,200,512` B、SHA-256 `b8458ab75704ebedc44fc64ebe000ddf97828687bf1af7896266b219469c826e` |
| Manifest | `requireAdministrator`（构建断言 + 注入后复读） |
| `verify-exe` / `verify-help-exe` / `verify-ai-token-exe` | `verify-exe` **11/11**、`verify-help-exe` **14/14**、`verify-ai-token-exe` **16/16** |
| 启动器十语言 | `--help --lang <code>` 10/10 exit 0 |
| EXE 资源完整性 | 十份字典、`/shared/locales.mjs`、`language-control.js`、十语提示词与三个 Schema 全部打包 |

> **功能副本来源**：本机应用控制策略（Smart App Control 强制模式）阻止事后打补丁的 asInvoker 副本，
> 因此上述三个 `verify-*-exe` 使用同一源码、同一 buildId `945bee868455` 的**单独 asInvoker 构建**
> 作为功能副本（`LOCALAPPDATA`/`TEMP` 指向 `tests/.tmp`）。`scripts/test-exe-copy.mjs` 断言正式 EXE
> 为 `requireAdministrator`、副本为 `asInvoker`、两者嵌入同一 buildId；正式 EXE 未被改动。
> EXE 资源完整性另经静态验证：`dist/LiveMemory.exe` 逐字节包含 `build/sea.blob`（5,493,959 B，
> 偏移 93,704,802），而该 blob 来自 `build/manifest.json` 的 237 个资源（含十份字典、版本 `0.15.0`、
> commit `e07233c`）。

### 2.0-V015.3 未验证（沿用 P42 结论）

- 真实双击 UAC（同意/拒绝）、干净 Windows 账户、Windows 原生启动器。
- 母语审校；Twitch/抖音真实采集；长报告多块翻译与真实 429。

## 2.0-P42 P42 / I18N-M3 本轮结果（2026-11-16）

### 2.0-P42.1 自动化

| 运行 | 结果 |
| --- | --- |
| 全量单元 `tests/unit/*.test.mjs` | **747 passed / 0 failed / 0 skipped（18,920 ms）** |
| 全量集成 `tests/integration/*.test.mjs` | **355 passed / 0 failed / 0 skipped（305,344 ms）** |
| 合计 | **1102 passed / 0 failed / 0 skipped** |
| 定向十语言字典/启动器 | **30 passed / 0 failed** |
| `ai-i18n-locales.test.mjs` | **4/4**（十语全链路、混合语言、界面/AI 独立、暂停→重启→恢复） |

### 2.0-P42.2 真实 Provider / 浏览器 / EXE

| 运行 | 结果 |
| --- | --- |
| `scripts/verify-ai-i18n-live.mjs` 单场 | **10/10** 语言，10 次请求 / 40,852 input + 7,108 output |
| `scripts/verify-ai-i18n-live.mjs` 画像 | **10/10** 语言，10 次请求 / 36,928 input + 4,576 output；`factLocaleRatio=1.0` |
| `scripts/verify-ai-memory-crosslang.mjs` | **4/4** 轮（zh→ko→de→zh），4 次请求 / 15,640 + 1,441；5 条事实共存、0 删除、0 跨观众证据 |
| `scripts/verify-ai-translation-live.mjs` | 5 语 **5/5** + 真实 401 失败回退；7 次请求 / 7,067 + 4,366；重复阅读 0 请求 |
| `scripts/verify-i18n-ui.mjs`（源码服务） | **440/440** 页面加载 PASS；40 张截图 |
| `scripts/verify-i18n-ui.mjs --exe` | **440/440** 页面加载 PASS；40 张截图 |
| `verify-exe.mjs` | **11/11** |
| `verify-help-exe.mjs` | **14/14** |
| `verify-ai-token-exe.mjs` | **16/16** |
| 旧 schema-15 → 16 升级 + 备份/恢复 | 计数/hash 全一致、settings 未改写、旧报告 200、恢复计数一致 |
| Bilibili 真实房间 | 19 条 chat、连接/停止正常；未登录 UID 0 符合口径 |
| YouTube 真实公开直播 | 62 条 chat、13 观众、62/62 稳定 channel id、3 条 gift 金额未知 |
| TikTok 真实 `@aljazeeraenglish` | 10 条 chat、5 观众、uid/msgId/text 缺失 0、0 重连、礼物 NOT-OBSERVED |
| Twitch | 12 个频道全离线 → 真实采集 **未验证**（EXE 7/9，2 项因无在播频道） |
| 抖音 | 仅自动回归；真实采集 **未验证** |

### 2.0-P42.3 未验证

- 真实双击 UAC（同意/拒绝）、干净 Windows 账户、Windows 原生启动器。
- 母语审校；十语言质量仅为机器判据 + 抽样阅读。
- Twitch/抖音真实采集；长报告多块翻译；真实 429/限流。
- 错误/恢复界面未做专项十语言截图（API 错误与恢复逻辑由测试覆盖）。

## 2.0 M6 本轮结果（2026-11-16，TIKTOK-M6）

### 2.0.1 自动化

| 运行 | 结果 |
| --- | --- |
| 定向（新增文件 + 受影响既有测试） | **26 passed / 0 failed** |
| 全量单元 `tests/unit/*.test.mjs` | **687 passed / 0 failed / 0 skipped（31,958.09 ms）** |
| 全量集成 `tests/integration/*.test.mjs` | **347 passed / 0 failed / 0 skipped（445,550.52 ms，与单元测试并行运行）** |
| 合计 | **1034 passed / 0 failed / 0 skipped** |

新增覆盖：

- `tests/integration/tiktok-concurrent.test.mjs`（3）：两个不同 TikTok room 同时启动并各自收到事件；
  同一 msgId 在两个 session 均保留（去重按 session 隔离）；稳定 UID 归属正确；停止 A 后 B 继续；
  A 断线重连仍是同一 session 且不碰 B；A 两次离线确认下播只结束 A；重复启动 A 409 且不新增 session。
- `tests/integration/tiktok-live-api.test.mjs`（4）：`/api/live/recordings` 同时返回两场及各自 messageCount；
  两场 AI report 分别 200；重复 A 409；通过共享 stop 路由停止 A 后 B 仍 connected 并继续计数。
- `tests/integration/tiktok-cross-platform.test.mjs`（1）：TikTok + Bilibili 同库并发，停止/结束互不影响。
- `tests/unit/live-new-ui.test.mjs`（5）：模拟入口移除、五个真实平台、活动列表与独立停止、
  `live.js` 全部字面翻译键存在、历史 mock 键保留、`/api/simulate/*` 仅作测试夹具。
- `tests/unit/tiktok-ui.test.mjs` 新增：不同 TikTok room 不再被当成重复。

### 2.0.2 真实平台 / EXE

| 运行 | 结果 |
| --- | --- |
| `scripts/verify-exe.mjs` | **10/10** |
| `scripts/verify-tiktok-exe.mjs @aljazeeraenglish` | **22/22 passed + 2 NOT-OBSERVED，0 failed** |
| `scripts/verify-tiktok-multi-exe.mjs` | **17/17 passed，0 NOT-OBSERVED，0 failed** |

真实双房间：`@aljazeeraenglish`（`7706695538414062349`）+ `@aljazeera`（`7706505863599508276`）；
两场均 connected，A 收到 4 条、B 收到 1 条真实 chat；重复 A 409；停止 A 后 B 保持 connected 且消息 1→2；
A/B session 不同、room 不同、UID/msgId 完整；两场 AI report 均 200。更早的 `@gbnews` B 运行 90 秒 0 条，
未计为通过。礼物/连送/订阅仍 **NOT-OBSERVED**。

其他平台真实回归（本轮）：Bilibili room `6`（真实 `7734200`）45 秒 **2 条 chat / 2 位可识别观众 /
2/2 平台 UID**，停止 `ended`。YouTube / Twitch / 抖音本轮**未重跑真实直播采集**；其适配器、服务与
会话隔离由 347 项集成测试覆盖，EXE 状态端点仍为 200，但不得写成真实采集通过。

### 2.0.3 合并 main 后回归（2026-11-16）

| 运行 | 结果 |
| --- | --- |
| 合并方式 | `git merge --no-ff feature/tiktok`，合并提交 `980de0f`，无冲突 |
| 合并后树 | 与 `feature/tiktok` 完全一致 |
| 全量单元 | **687 passed / 0 failed / 0 skipped（17,701.12 ms）** |
| 全量集成 | **347 passed / 0 failed / 0 skipped（270,438.05 ms）** |
| 合计 | **1034 passed / 0 failed / 0 skipped** |
| `git diff --check` | 通过 |
| 五平台路由 | `/api/{bilibili,youtube,twitch,douyin,tiktok}/connect` 均存在 |
| 五平台打包 | `build/manifest.json` 含五平台模块（Bilibili 9 / YouTube 7 / Twitch 7 / 抖音 14 / TikTok 10） |
| SQLite / AI / analytics | 相对合并前 main 无变更；schema 16 |
| `verify-exe` | **10/10** |
| `verify-tiktok-exe @aljazeeraenglish` | **22/22 + 2 NOT-OBSERVED** |
| `verify-tiktok-multi-exe` | **17/17**；A 1 条 / B 2 条真实 chat；停 A 后 B 2→3 |
| EXE | Build ID `e48016f19362` / commit `980de0f` / SHA-256 `1b8cbe63…` / requireAdministrator |

真实双房间 session：A `ses_01M7HC2VBSFYPV4JBW1P`、B `ses_01M7HC33MSXWTZVR5JN6`；
产物 `tests/.tmp/verify-tiktok-multi-2026-11-16T05-08-00-619Z`（不提交）。样本很小，
不代表长期多房间压力测试；真实礼物/连送/订阅仍 **NOT-OBSERVED**。

## 2.0 上一轮结果（2026-11-15，DOUYIN-M2M3 + Twitch 合并）

### 2.0.1 Twitch 合并后回归

- 合并提交 `d5e9a7c`（`main`）；合并后全量 **875 passed / 0 failed / 0 skipped（215,586.9 ms）**。
- 合并前工作区干净；无冲突；`feature/twitch` 保留。

### 2.0.2 抖音专项（新增 48 项）

| 文件 | 数量 | 覆盖 |
| --- | --- | --- |
| `tests/unit/douyin-link.test.mjs` | 4 | URL/房间号、share 形式、拒绝用户/视频/搜索/短链 |
| `tests/unit/douyin-messages.test.mjs` | 10 | protobuf 编解码/截断/未知字段、gzip、昵称/UID/原文/Unicode、礼物、连送、无金额、TTL |
| `tests/unit/douyin-client.test.mjs` | 7 | 公开页解析（status 2/4）、匿名 cookie、签名 URL、429/403/404、风控页 |
| `tests/unit/douyin-adapter.test.mjs` | 5 | 连接、去重、心跳、连送最终态、重连、两次离线、停止 |
| `tests/unit/douyin-login.test.mjs` | 9 | 匿名状态、风控阻止、QR JSON、轮询成功/过期、过期检查、Cookie 白名单 |
| `tests/unit/douyin-ui.test.mjs` | 6 | 三语键集/占位符、UI/路由/监控/构建接线、无 innerHTML |
| `tests/integration/douyin-session.test.mjs` | 3 | 真实 SessionManager/EventIngest/SQLite/AI 包、多房间、非付费事件不写库 |
| `tests/integration/douyin-monitoring.test.mjs` | 4 | 自动开播、离线不出场、not-found、双目标独立 session |

### 2.0.3 全量

- `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`：
  **923 passed / 0 failed / 0 skipped（283,515.6 ms，2026-11-15）**。

### 2.0.4 正式 EXE

| 脚本 | 结果 |
| --- | --- |
| `verify-douyin-exe.mjs`（真实抖音 + 自动监听 + 重启 + AI + 三平台状态） | **17/17**；礼物 1 条 NOT-OBSERVED |
| `verify-exe.mjs` | **10/10** |
| `verify-p0-5-exe.mjs` | **12/12** |
| `verify-p0-2-exe.mjs` | **13/13** |
| `verify-help-exe.mjs` | **14/14** |
| `verify-ai-token-exe.mjs` | **16/16** |

### 2.0.5 真实平台

- 抖音 `708764876300`：公开页 `status=2`；源码路径 20 秒 7 条 chat（7/7 UID/昵称/消息 ID/CJK、0 重复）；
  正式 EXE 2 条 chat（2/2 同上）；0 gift。
- Bilibili 房间 `6`（真实 `7734200`）20 秒：6 条消息 / 6 个可识别观众 / 0 付费 / 6 个 viewer profile，停止 `ended`。
- YouTube `4t4AQ15yj1M` 12 秒：75 条消息 / 12 位活跃观众 / 0 付费，停止 `ended`。
- Twitch 正式 EXE `verify-twitch-exe` **20/20**（真实频道、自动监听、重启、AI、三平台状态）。

## 2.1 本轮结果（2026-11-14，RC0-MEMORY-QUALITY）

- 全量：**814 passed / 0 failed / 0 skipped（248,833 ms）**。
- 新增 **10 unit**：`tests/unit/memory-quality-metrics.test.mjs`（别名/归一化、严格召回、
  漏提、无证据支持、歧义单列、跨观众、误收、重复、同名不同人、成本）。
- 新增 **7 integration**：`tests/integration/memory-quality-gold.test.mjs`
  （15 类标准答案集一致性；5/10/20 人批次每位观众一次且 oracle 100% 严格召回/准确率；
  标准答案不泄漏；退化答案被度量；跨观众证据导入前拒绝；150 条高频观众披露 120/30 截断；
  昵称变化同一 ID、同名不同 ID 不合并）。
- 归档真实重评（只读，无新请求）：`scripts/memory-quality-eval.mjs p03`；
  结构对照：`scripts/memory-batch-structure.mjs`。
- 既有 AI/画像/补答/Token/备份/认证/平台/UI 测试全部通过；未放宽任何断言。
- EXE 矩阵结果见 `docs/archive/MEMORY_QUALITY.md` §10 与 `docs/STATUS.md` §0.28.5。

## 2.2 本轮结果（2026-11-14，RC0-FINAL-ACCEPTANCE）

- 全量：**819 passed / 0 failed / 0 skipped / 0 cancelled / 0 todo（397,114.9 ms）**。
- 新增 **5** 项，对应本轮 2 个 P0：
  - `tests/unit/memory-engine.test.mjs`：confirm 无证据不得提升 inferred→stated；
  - `tests/unit/memory-engine.test.mjs`：匹配 add 无证据不得提升/激活；
  - `tests/integration/memory-ai-workflow.test.mjs`：stated confirm 无证据被跳过，不创建版本；
  - `tests/integration/unified-analysis-memory.test.mjs`：嵌入分析中的 stated confirm 无证据不得提升；
  - `tests/integration/memory-ai-workflow.test.mjs`：同 batch 跨观众证据返回 `MEMORY_EVIDENCE_OTHER_VIEWER`，0 写入。
- 既有断言未放宽；未用修改断言掩盖缺陷。
- 正式 EXE 矩阵：`verify-exe` 10/10、`verify-p0-5-exe` 12/12、`verify-p0-2-exe` 13/13、
  `verify-ai-token-exe` 16/16、`verify-youtube-lifecycle-exe` PASS。
- 真实平台：Bilibili 5050（9 chat / 4 viewers / ended）、YouTube Sky News `LXQz2kkE-C0`
  （8 chat / 8 channel id / 7 active / ended）。
- 真实浏览器：外部 Chrome 154 + 正式 EXE，fragment→Cookie `authenticated: true`；页面无异常。
- 归档质量：严格召回 15.1% / 24.5% / 29.5% / 18.0%；错误 stated 25.0%–31.1%；跨观众 0；重复 0。
- 已知脚本陈旧：`scripts/verify-memory-ui.mjs` 15/21，6 项针对已移除的 `/memory` 工作区或检查了错误观众；
  不作为产品失败，列入 P2 测试债。完整报告 `docs/verification/RC0_FINAL_ACCEPTANCE.md`。

## 3. 覆盖清单

### 3.1 单元

| 文件 | 覆盖 |
| --- | --- |
| `locale.test.mjs` | 语言别名、非法值、十语言族/地区/script 降级矩阵、`aiOutputLocale` 收窄、AI 输出子集 |
| `theme.test.mjs` | 三种主题、系统解析、存储模式 |
| `money.test.mjs` | 两位/零位小数币种、四舍五入、非法值、精确乘法 |
| `events.test.mjs` | 规范化、身份命名空间、礼物金额、免费/未知金额、别名、时间秒/毫秒、去重键、非法输入、超长文本、Emoji 安全截断、emote 元数据与指纹 |
| `emoticons.test.mjs` | Unicode Emoji / VS16 / 肤色 / ZWJ 保留、grapheme 截断、表情规范化/去重/上限、AI 可读文本、未知表情标记、括号文字不误判、字典/JSON 往返 |
| `time.test.mjs` | ISO/秒/毫秒互转、非法值、时长格式 |
| `hotness.test.mjs` | 桶大小、桶内计数/独立观众/支付、裁剪尾部、进行中桶、空场次、币种分账 |
| `i18n.test.mjs` | 十份字典键集一致（各 2,265 键）、非空、占位符一致、无整句英文残留（逐语言白名单）、未解析键；启动器十语键集一致 |
| `zip.test.mjs` | CRC32 参考值、读写、UTF-8 名、路径穿越拒绝、空归档 |
| `settings-store.test.mjs` | 默认值、加载、损坏回退与备份、校验、原子持久化 |
| `lock.test.mjs` | 获取/释放、存活进程拒绝、陈旧锁接管、损坏锁、PID 判定、runtime 文件 |
| `launcher.test.mjs` | 参数解析、非法端口/语言、未知参数、状态行；十语言码与地区变体（`pt-PT`、`zh-HK`）|
| `launcher-console.test.mjs` | 控制台输出所选语言；无 Unicode 时英文 ASCII 回退并折叠非 ASCII；写入失败不中止启动 |
| `data-dir.test.mjs` | Windows 目录顺序、显式目录、不可写报错、回退、临时目录兜底、默认目录只是偏好、写探测失败步骤 |
| `startup-log.test.mjs` | JSONL 启动日志、临时目录回退、敏感值脱敏、迁入数据目录、失败报告 |
| `instance.test.mjs` | 健康探测、不可达/外来服务/PID 不一致/缺少 runtime 的判定 |
| `diagnostics.test.mjs` | 交互式等待按键、非 TTY 不阻塞、`--no-wait`、对话框禁用 |
| `bootstrap.test.mjs` | 解压候选目录、标记校验、原子解压、路径穿越拒绝、十语失败文本、十语言族语言选择 |
| `logger.test.mjs` | 敏感键脱敏、自由文本中的凭据、JSON 片段、无误伤 |
| `bilibili-wbi.test.mjs` | 公开测试向量、mixin key、键提取、排序/编码 |
| `bilibili-protocol.test.mjs` | 头布局、鉴权包、心跳、多包、zlib/brotli、人气、异常长度、命令归一化 |
| `bilibili-mapper.test.mjs` | 弹幕身份/UID=0/打码昵称、付费/免费礼物金额、不可整除标记、SC 元→分、大航海不记账、V2 嵌套、补充 toast 去重、时间戳、`info[0][13]` 表情元数据、纯表情消息、括号文字不误判、`dm_v2` 不伪造 |
| `bilibili-cookie.test.mjs` | Set-Cookie/URL 双来源、SESSDATA 必需、白名单、加密存储、篡改返回 null、状态不含 Cookie |
| `bilibili-adapter.test.mjs` | 鉴权包内容、立即心跳、事件映射、鉴权失败、close 后重连调度 |
| `bilibili-qr.test.mjs` | vendored MIT QR 库可用、登录 URL 生成矩阵、定位图案、确定性、长 URL 容量 |
| `youtube-link.test.mjs` | 全部官方链接形式（watch / `/live/` / youtu.be / embed / shorts / 裸 ID / 移动域名）、播放列表/频道/外站/javascript 拒绝、错误键与 400 |
| `admin.test.mjs` | 管理员检查成功/失败/未知、非 Windows |
| `native-dialog.test.mjs` | 原生选择器脚本 Base64、成功路径（中文/空格）、取消、脚本错误、spawn EPERM、结果文件清理 |
| `profile-scan.test.mjs` | 单/多用户 LiveMemory 数据目录扫描、首次运行、不可读根目录 |
| `pe-manifest.test.mjs` | node.exe RT_MANIFEST 读取、asInvoker 归一、容量检查、构建脚本断言 |
| `youtube-simplified.test.mjs` | 官方 YouTube 模块/路由/UI 删除、三语只含简化文案 |
| `youtube-retention.test.mjs` | 天数钳制（最大 30）、只清理过期 YouTube 原文、Bilibili 不动、金额/计数/身份保留、badges/amount_display 清理、过期昵称清理、`app_meta` 记录 |
| `youtube-anonymous-parser.test.mjs` | 真实页面/续页结构、显式/裸 `$`/`¥` 币种、格式化金额、Unicode/自定义表情、badges、watch 状态、gift 无身份、会员不猜价格 |
| `youtube-anonymous-adapter.test.mjs` | continuation 失效重开、网络错误退避恢复、不结束场次、匿名快照 |
| `youtube-mapper.test.mjs` | 文本/Unicode Emoji/`:code:`、身份缺失、Super Chat 多币种、`amountMicros` BigInt 换算与半进位、Super Sticker、新会员/里程碑/赠送/收到赠送、`is_paid` 语义、忽略删除/封禁/未知事件 |
| `broadcaster.test.mjs` | YouTube channelId vs 视频 ID、Bilibili anchor uid/room fallback/unresolved、mock、质量排序、控制字符清洗 |
| `header-language.test.mjs` | 十种语言原生名称、Header 双控件、主题控件并存、十语语言/数据管理键、十语言自动下拉 |
| `live-multi-ui.test.mjs` | 直播页使用多场 API、停止路径、Top 100 接口、viewToken、标签/排行榜容器、无 innerHTML、无旧 livesummary 轮询 |
| `history-ui.test.mjs` | 列表与详情共用 `session-actions`、搜索端点/筛选参数/不读 events 正文、删除确认字段与勾选、DELETE 客户端、无 innerHTML、共享 modal、响应式/菜单键盘 CSS、路由与事务守卫、三语键 |
| `identity-labels.test.mjs` | 三语标签为「可识别观众」、未识别消息警告、直播/历史/AI 字段使用、CSS 类；禁止把可识别观众写成总观众 |
| `ai-prompts.test.mjs` | 三语提示词的批次/汇总/来源字段语义一致、提示词版本记录、Schema 1.0/1.1 兼容、未知字段拒绝、真实包元数据构造结果通过语义校验 |
| `ai-ui.test.mjs` | AI 页面无 innerHTML/eval、完整端点、历史详情报告入口、三语 M6 键、AI 与本地统计分离、切片提示不声称视频分析 |
| `backup-format.test.mjs` | STORE 读取、ZIP Slip/绝对/盘符/反斜杠/目录/重复名、符号链接/压缩/data descriptor、压缩炸弹/条目数/大小/总量上限、CRC 篡改/截断、manifest 伪造格式/未来版本/未来 schema/凭据/加密、设置白名单、目标路径、文件选择器脚本 |
| `backup-ui.test.mjs` | 设置页真实卡片与端点、预览字段（时间/规模/场次/观众/记忆/报告/凭据/覆盖/重连）、三语键与占位符、全部错误码翻译、无 innerHTML/alert |

### 3.2 集成

| 文件 | 覆盖 |
| --- | --- |
| `storage.test.mjs` | 迁移幂等、事件聚合、重复投递不翻倍、跨场次观众、昵称历史、跨平台隔离、匿名事件、崩溃恢复、内容清理、非 live 拒绝写入、表情元数据持久化、清理同时移除表情 |
| `migration-emotes.test.mjs` | v1 旧库升级到 v8；旧消息保留且 `emotes=NULL`；旧场次无主播信息保持 unresolved；新表/索引/列存在；`archived_at/end_reason` 默认 NULL |
| `ai-import.test.mjs` | 单批导出/导入/报告证据；非法 JSON/缺字段/错误类型/未知字段/Schema 版本；场次/任务/批次/job/主播/观众错误；未知消息与越界时间；重复导入；同任务新版本；故障注入回滚；归档导入；删除后失效；原文清理证据；跨主播隔离；旧版包兼容；HTML/控制字符；8 MB 上限；大结果性能 |
| `ai-batching.test.mjs` | 2500 条 5 批无丢失/重复、seq 映射唯一、乱序/重复/缺失批次、提前汇总拒绝、汇总包无消息、最终报告不拼接、12 批 6000 条、重新分析新 job/新 batch id |
| `ai-api.test.mjs` | HTTP 任务/批次/下载/提示词/预览不写/导入/重复/版本 409/汇总/最终报告/结果下载/请求上限/删除后结构化失败 |
| `ai-migration.test.mjs` | 真实 v7→v8 升级保留旧包来源与列默认值、新表存在、删除会话级联 AI 任务/结果/证据 |
| `youtube-anonymous-session.test.mjs` | 本地假公开网页：唯一 web 模式、无登录/Key、watch/chat 检查、SC `HK$`、gift 无 Channel ID、badge、会员/Sticker、重复与 ticker 去重、自动结束、30 天上限、AI 包 |
| `session-multi.test.mjs` | 多场独立 adapter/会话/事件、重复房间拒绝、停止/失败隔离、交错写入去重、启动恢复、Top 100 稳定排序/搜索/同名不合并 |
| `live-api-multi.test.mjs` | 双 YouTube HTTP 并发、事件归属、重复 409、Top 100、共享观众跨主播 scope、停止一场另一场继续、重启恢复 |
| `api.test.mjs` | health/bootstrap、CSP、设置校验与持久化、模拟记录、事件列表、重复开始 409、停止、历史与详情、分析包下载与校验和、观众列表/档案/关注、SSE、Host/Origin/路径穿越/404、runtime 文件、重启后设置保持 |
| `ai-package.test.mjs` | 包结构、任务与计数、seq 顺序、校验和、三语说明不混英文、导出记录、未知场次返回 null、表情字典去重/引用、`content_ai` 按需出现、未知表情标记、重复表情包大小控制 |
| `broadcaster-identity.test.mjs` | 同一 YouTube 账号在两个主播、同一主播多场、重名不合并、改名不拆分、跨平台同名不合并、主播维度发言/付费/币种、新/回访、v4→v5 迁移、AI 包 context 隔离、HTTP 范围接口 |
| `storage-management.test.mjs` | 位置记录原子写/镜像/相对路径拒绝、目标安全校验/UNC/冲突/空间、迁移复制校验与旧目录保留、复制中断回滚、**新数据空间空库+设置/凭据保留**、清空保留设置与凭据、出厂重置、应急快照一致性 |
| `history-management.test.mjs` | 三场并发停止一场其余继续、重复停止 409、同房间重启新场次、归档持久化/默认隐藏/取消归档/live 拒绝、永久删除专属数据与共享观众聚合重建、孤立 broadcaster 清理、focused 保留、导出文件删除、确认/live/adapter 守卫、数据库故障事务回滚 |
| `history-search.test.mjs` | 主播名称/稳定 ID、中日英混合标题、观众稳定 ID/昵称/历史昵称、同名不同身份不合并、跨平台/跨主播、筛选组合、隐藏归档计数、分页、通配符字面、匿名不可检索、1200 场性能 |
| `history-api.test.mjs` | HTTP 搜索/筛选、归档/取消、列表与详情两个停止端点、删除确认与 400/409、观众单场发言、删除后 404 与无关场次保留 |
| `identity-stats.test.mjs` | 同一用户多弹幕、多用户、同名不同 UID、UID 缺失/空串/数字 0、数字与字符串 UID 一致、礼物/SC/大航海、跨场次全识别/部分识别、summary/history-search/serializer 三处一致、结束后计数不变 |
| `backup-restore.test.mjs` | 完整备份内容/清单/无凭据；录制中 + WAL 未 checkpoint 备份一致；中途取消；写入失败/磁盘不足/覆盖冲突；损坏/缺失/未来版本/损坏 SQLite/ZIP Slip/压缩炸弹拒绝；全新绝对路径恢复并核对场次/观众/AI 报告/长期事实/设置/无凭据/无旧绝对路径；重新启动；重复恢复幂等；恢复中途失败回滚；启动 journal 回滚与提交；维护期间 401/503/job 可读；AI 写入调度期间备份一致性 |
| `api-auth.test.mjs` | 备份 status/create/inspect/restore/jobs/open/pick 全部要求会话 Cookie |

## 4.0 本轮结果（2026-11-14，RC0 P0-2 完整备份/恢复）

```text
新增专项：3 个文件 / 24 个用例
  tests/unit/backup-format.test.mjs        9
  tests/unit/backup-ui.test.mjs            5
  tests/integration/backup-restore.test.mjs 10
全量：见 docs/STATUS.md §0.25（node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"）
```

覆盖任务要求的 24 项：正常备份、WAL 在线一致、取消、写入失败、磁盘不足、校验和错误、内容缺失、格式不兼容、ZIP Slip、压缩炸弹、超大归档、损坏 SQLite、正常恢复、恢复中途失败回滚、恢复时强制终止进程（journal 回滚/提交）、恢复后重启、跨电脑新目录、历史观众与事实、AI 结果、旧凭据不导入、恢复期间未授权 API、重复恢复幂等、备份与直播采集并发、备份与 AI 写入并发。

## 4. 本轮结果（2026-11-12，观众身份专项）

```text
tests 610
pass  610
fail  0
duration ≈ 118.6s
```

无跳过、无 todo。新增 `tests/integration/identity-stats.test.mjs`、`tests/unit/identity-labels.test.mjs`；`events.test.mjs` 增加 UID=0 防御。另用用户数据库副本启动服务，实测 `/api/sessions`、`/api/history/search`、场次详情对同一 Bilibili 场次均返回 `727 条消息 / 2 可识别观众 / 726 未识别`，重启后不变。未修改用户原库。

## 4.1 历史结果（2026-11-09，v0.8.0，M6）

```text
tests 354
pass  354
fail  0
duration ≈ 48.3s
```

无跳过、无 todo。新增 M6 导入/分批/汇总/报告/提示词/UI 结构测试；更新 schema 8 与 v0.8.0 断言。

新增覆盖重点：

- **完整往返**：单批导出 → 构造 Schema 合法结果 → 预检查 → 导入 → 报告；证据解析到真实事件行。
- **非法输入**：非法 JSON、缺字段、错误类型、未知字段、错误 Schema 版本、错误场次/任务/批次/job/主播/观众、
  不存在的消息引用、越界时间、重复导入、同任务新版本、数据库故障回滚。
- **分批**：2500 条 5 批无丢失/重复；乱序、重复、缺失；提前汇总拒绝；汇总包不含原始消息；最终报告不拼接；
  12 批/6000 条映射；重新分析生成新任务与新批次 id。
- **安全**：AI 文本只按白名单保存、控制字符清理、`<script>`/`<img onerror>` 只显示为文本；页面无 innerHTML/eval。
- **保留/删除**：原文清理后证据标记不可用；归档可导入；删除场次级联 AI 任务/结果/证据与包文件；
  `maintenance` 清空包含全部 AI 表。
- **提示词**：三语语义结构一致，版本记录到任务与包，Schema 1.0/1.1 兼容。
- **打包 EXE**：真实 v7→v8 升级、UI 创建 3 批、粘贴导入、汇总包、最终报告、重启保持。

**真实 AI 状态**：本轮未调用真实 AI 服务；导入结果是使用真实包元数据构造的合成结果。
不得把上述结果描述为“真实 AI 文件往返已验证”。

## 5. 本轮结果（2026-11-09，v0.7.0，历史）

```text
tests 318
pass  318
fail  0
duration ≈ 25.0s
```

无跳过、无 todo。新增历史管理、搜索、HTTP、UI 结构守卫；更新 schema 7 迁移与版本断言。

新增覆盖重点：

- **场次管理**：三场并发中停止一场其余继续；归档持久化与默认隐藏；永久删除专属行、共享观众聚合重建、孤立主播清理、导出文件删除；故障注入事务回滚。
- **搜索**：主播、标题、观众（稳定 ID/昵称/历史昵称）；同名跨平台身份分离；中日英混合；筛选组合、分页、通配符字面、匿名不可检索、大规模性能。
- **UI**：列表/详情共用操作菜单、搜索与筛选、归档、停止、删除确认、观众下钻、键盘、390px、黑暗主题与中文。
- **数据兼容**：schema 7 仅新增列与索引；打包 EXE 用真实 v6 数据库升级并保留历史。
- **打包 EXE**：搜索、归档、停止、删除、重启保持与删除不复活。

## 6. 手工 / 脚本验证记录

| 项目 | 方法 | 结果 |
| --- | --- | --- |
| 启动器中文控制台 | `node src/launcher/launcher.mjs --no-open --lang zh-CN` | ✅ 名称/版本/数据目录/地址/记录状态/退出方式 |
| 启动器默认英文控制台 | EXE asInvoker 副本无 `--lang` | ✅ “Local-first livestream memory system / Idle (not recording)” |
| 多直播标签界面 | `demo-multi-recording.mjs` + `verify-live-ui.mjs` | ✅ 3 标签、Top 100、搜索、档案跳转、重入、390px，10/10 |
| 真实多场并发 | `verify-live-multi.mjs` | ✅ 2 YouTube、YouTube+Bilibili、3 场；隔离 0 串场；停止一场其余继续（见 §12.3） |
| 真实 EXE 多场并发 | EXE asInvoker 副本 + `--base` 附加 | ✅ 3 场真实直播，3/3 connected，重复 409，停 A 后 2 场 connected |
| 启动器日文控制台 | 保存语言=ja 后再次启动 | ✅ 日文提示 |
| 单实例 | 第二个进程同数据目录 | ✅ 提示已在运行，显示 URL，退出 0 |
| 非法参数 | `--port abc` | ✅ 退出 2 |
| `--help` 三语 | `--lang ja/en/zh-CN` | ✅ |
| 模拟直播 | API + 浏览器 | ✅ 消息、图表、动态、观众统计正确；含 Emoji 与平台表情样本 |
| AI 分析包 | 下载/读取 ZIP | ✅ 6 个文件，manifest 校验和一致，UTF-8 正常 |
| Emoji 界面 | 无头 Chrome 截图 | ✅ Unicode Emoji 原文显示 |
| AI 任务说明 | 无头 Chrome 截图 | ✅ 明亮中文、黑暗日语、390px 移动端 |
| 明亮/黑暗/跟随系统 | 截图 + 设置持久化测试 | ✅ |
| 中文/日语/英语界面 | 截图 | ✅ |
| 390px 响应式 | 截图 | ✅ 无横向溢出 |
| Header 语言 | Headless Chrome + DevTools | ✅ 中文/日语/英语/黑暗日语/390px；三语原生名称 |
| 数据目录迁移界面 | Headless Chrome + 真实本地服务 | ✅ 迁移对话框、结果 12→12 事件、新位置卡、位置记录 |
| 清空数据界面 | Headless Chrome + 真实本地服务 | ✅ DELETE/RESET 对话框、结果 3/12/4→0/0/0、清空后观众页为空 |
| 多主播界面 | Headless Chrome + 真实本地服务 | ✅ 范围选择、排序、Mika 在 A/B 分别统计、全局概览 |
| 迁移完整性 | SQLite 直接校验 | ✅ 旧/新 schema=6、integrity=ok、3/12/4/8/5/2 一致 |
| 清空完整性 | SQLite 直接校验 | ✅ 全部业务表 0、integrity=ok；备份 3/12/4、integrity=ok |
| 备份快照 | `VACUUM INTO` + 直接校验 | ✅ 快照在数据目录之外、integrity=ok、内容保留 |
| 历史搜索/管理 UI | `demo-history.mjs` + `verify-history-ui.mjs` | ✅ **27/27**：标题/主播/观众搜索、同名跨平台、筛选、归档/取消、停止、删除确认、详情、键盘、390px、黑暗中文 |
| EXE 历史管理与升级 | `verify-exe-history.mjs`（打包 EXE asInvoker 副本） | ✅ **19/19**：真实 v6→v8、搜索、归档、重启保持、停止、删除、共享观众聚合、专属观众清理 |
| EXE AI 往返 | `verify-exe-ai.mjs`（打包 EXE asInvoker 副本） | ✅ **14/14**：真实 v7→v8、3 批创建/粘贴导入/汇总/报告/重启保持 |
| EXE 构建 | `node scripts/build-windows.mjs` | ✅ 90.6 MB，117 资源，SHA-256 `24227987…`；Manifest `requireAdministrator` |
| EXE Manifest | `scripts/pe-manifest.mjs` / `verify-exe.mjs` | ✅ level=`requireAdministrator`，773 bytes |
| EXE 非提升启动 | `spawnSync` 最终 EXE | ✅ Windows 返回 `EACCES`（未进入程序） |
| EXE 功能矩阵 | `scripts/verify-exe.mjs` | ✅ **10/10**（manifest + 9 场景；非提升会话使用 asInvoker 副本并明确打印） |
| EXE 管理员提示 | asInvoker 副本 `--lang zh/ja/en` | ✅ 三语消息、退出 1 |
| EXE 新代码验证 | 全新数据目录启动 | ✅ schema=8、version=0.8.0 |
| EXE 旧库升级 | v6/v7 数据库启动打包 EXE | ✅ schema 8、历史完整、归档重启保持、删除不复活、AI 任务/报告重启保持 |
| YouTube 公开网页本地端到端 | 假网页 + `startServer` | ✅ 唯一 web 路径、5 条事件、SC HKD、gift 无身份、badge、自动结束 |
| YouTube 真实房间 A（历史 v0.3.0） | `FKLZiufsCk0` 35 秒 | ⚠️ 旧样本，不能作为当前版本验收（当前见 §12.3） |
| YouTube 真实房间 B（历史 v0.3.0） | `gXawf8GZDI8` 35 秒 | ⚠️ 旧样本，不能作为当前版本验收（当前见 §12.3） |

## 7. 尚未验证（必须如实保留）

1. 真实 Ctrl+C 优雅退出（自动化无法发送控制台信号）。
2. 干净 Windows 10/11 虚拟机（非管理员、无 Node）。
3. EXE 代码签名/杀毒误报。
4. **真实 UAC 交互**：当前进程 Low Mandatory Level，未点击“是”；最终 EXE 只验证 Manifest 与非提升启动 EACCES，管理员批准后的完整启动/选择器/迁移/SQLite 未人工验证。
5. **真实文件夹选择器点击/取消/选择**：无交互桌面；只验证 PowerShell 可启动（PICKER_TIMEOUT）与假进程单元测试。
6. **YouTube 真实直播采样**：v0.6.0 已完成真实并发采样（2 YouTube、YouTube+Bilibili、3 场、EXE 附加），见 §12.3；仍未覆盖数小时长直播、真实 429/验证码/年龄墙、全部事件类型与官方授权。
7. YouTube 公开网页真实 429/验证码/consent/age wall、长时断网（只有逻辑分支测试）。
8. 跨电脑备份迁移（M5）。
9. AI 结果导入与 Schema 校验（M6）。
10. 长时间（>4h）直播的稳定性与内存占用。
11. 多显示器 / 高 DPI 控制台字体。
12. Bilibili 其他房间、全局表情、粉丝牌表情、动态表情图片；`dm_v2` 解码。
13. 礼物 / SC / 大航海真实事件字段复核。
14. **YouTube 公开网页接口**：只做了两个历史 35 秒样本；未验证数小时长直播、真实 429/验证码/consent/age wall、不同地区币种、Super Sticker/会员/赠送会员。
15. **公开网页路径条款合规**：未取得 YouTube 书面许可或法务结论；不得把“技术可用”描述为“允许使用”。
16. **真实断盘/断电/磁盘写满**：迁移回滚通过注入 `afterMove` 失败测试，未做物理中断演练；空间不足通过注入 `statfs` 测试。
17. **映射网络盘**：只识别 UNC 并拒绝；盘符映射的网络盘未自动检测。
18. **数据清空文件删除**：数据库事务与 `VACUUM` 已测；文件删除为尽力而为，未做断电中断验收。
19. **旧 YouTube 场次归属**：保持 `unresolved`，没有手动指派 UI。

## 8. M3 起需补充的测试

- 平台消息解析：用录制的真实消息样本（脱敏）做夹具，验证字段映射与金额单位。
- 断线重连：模拟 close/心跳超时，验证指数退避与去重。
- 身份缺失：UID 为空时不得更新画像。
- 金额单位：每个平台单独断言“1 单位货币 = N minor units”。
- 真实直播间验收表（房间号、日期、事件类型、字段核对）。
- 迁移/删除的物理中断演练（拔盘、断电、磁盘写满）。
- 旧场次主播归属与单场/观众删除 UI。

## 9. 真实直播间验收（2026-11-08，匿名连接）

| 房间号 | 时长 | 观测 | 结论 |
| --- | --- | --- | --- |
| 21144080 | 30s | 142 条 `DANMU_MSG` | 142/142 带 UID 与昵称；`info[1]` 文本、`info[2][0]/[1]`、`info[9].ts` 映射正确 |
| 5050 | 25s | 77 条 `DANMU_MSG` | 72 条 UID=0 且昵称打码 → 记 `viewer_uid=null`、`source_quality=unknown`，不合并 |
| 7734200 | 20s | 弹幕与互动事件 | 短号 6 解析正确，连接稳定 |
| 5050 | 20s | HTTP 端到端 | `room → connect → 3 条事件入库 → disconnect`，场次 `ended`，计数一致 |
| 5050 | 35s | 32 条 `DANMU_MSG` | 21 条带 `info[0][13]`；`emoticon_unique`、URL、宽高、`is_dynamic` 可用；`info[1]` 为文字标签；`dm_v2` 空 |
| 5050 | 15s | 22 条 `DANMU_MSG` | 19 条带 `info[0][13]`；文字标签示例「就这」「乐」「Wow」；无 `[xxx]` 括号文本 |

未观测到 `SEND_GIFT` / `SUPER_CHAT_MESSAGE` / `GUARD_BUY` / `USER_TOAST_MSG` / `SEND_GIFT_V2`，因此这些事件的真实字段与金额单位仍标记为未验证。平台表情只在 `5050` 采样，不能代表所有房间/所有表情类型。

## 10. YouTube 公开网页本地端到端（v0.5.0，**假网页，非真实平台**）

> 数据来自 `tests/integration/youtube-anonymous-session.test.mjs` 的本地假 watch/live_chat 服务器。它证明「HTTP → 解析 → mapper → 去重 → SQLite → 读模型 → 历史/AI 包」链路可运行，**不是真实 YouTube 采样**。官方 Data API 假测试已随实现删除。

| 项目 | 结果 |
| --- | --- |
| 接入状态 | 只有 `mode=web`；无登录/Key/Cookie/配额字段 |
| 链接形式 | `/live/<ID>`、`youtu.be/<ID>`、裸 ID |
| 入库事件 | **5 条**：chat、Super Chat、membership、Super Sticker、gift；重复 chat 与 ticker 被丢弃 |
| Super Chat | `HK$2,000.00` → HKD 200000 最小单位，保留原显示文本 |
| gift 身份 | 无 Channel ID → `viewer_uid=null`，不按昵称建档案 |
| badge | moderator / member 文本保留 |
| 自动结束 | 假聊天结束后场次 `ended`，历史可读 |
| 保留 | `youtubeRawRetentionDays` 上限 30；超过 400 |
| AI 包 | `messages.jsonl` 含 badge、`amount_display`、`amount_minor` |
| 登录/模式 | `/api/youtube/login/status` 404；PATCH `youtubeCaptureMode` 400 |

真实环境仍需补测：真实消息条数、身份完整率、真实 Super Chat/会员样本、真实 429/断网/页面改版。

## 11. YouTube 公开网页真实采样（历史，2026-11-08 / v0.3.0）

> 来源：`scripts/verify-youtube-anonymous.mjs`，真实公开直播，无 Cookie / 无 OAuth / 无用户 API Key。只打印聚合，不打印正文或昵称。

| 房间 | 时长 | actions | 事件 | chat | 经济 | 稳定 Channel ID | badge | 错误/重复 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `FKLZiufsCk0` | 35s | 92 | 86 | 85 | 1 SC `HK$2,000.00` → HKD 200000 | 86/86（100%） | 49 | 0 / 0 |
| `gXawf8GZDI8` | 35s | 103 | 100 | 87 + 13 gift | 13 gift，金额未知 | chat 87/87；gift 0/13 | 3 | 0 / 0 |

- **重要：以上是 v0.3.0 的历史样本；v0.6.0 已另行完成真实并发采样（§12.3），不得把旧样本当作当前版本验收。**
- 2026-11-09 尝试重新运行这两个旧链接，均返回 `YOUTUBE_NOT_LIVE_ENDED`；没有可用直播，因此没有新样本。
- `pollCount=3`，`failures=0`，`endReason=null`；手动停止后场次 `ended`。
- 未观测到 Super Sticker、会员里程碑、赠送会员；这些只有结构化测试，不是真实样本。
- 重连没有在真实环境触发；`youtube-anonymous-adapter.test.mjs` 模拟 continuation 失效与网络错误，确认不结束场次。
- 官方 API 并排对照已随 v0.5.0 实现删除，不再作为后续目标。
- 兼容性：该接口不是官方 API，可能违反 YouTube ToS；详见 `YOUTUBE_ANONYMOUS_RESEARCH.md`。

## 12. 多主播与数据管理专项验证（v0.4.0）

| 场景 | 结果 |
| --- | --- |
| 同一 YouTube Channel ID 出现在主播 A、B | ✅ 一个 `viewers` 行；两条 `viewer_broadcasters`；A/B 统计独立 |
| 同一观众在同一主播多场 | ✅ scope 内 `session_count` 增加；另一主播不变 |
| 两个不同观众昵称完全相同 | ✅ 两个稳定 ID，不合并 |
| 同一观众更换昵称 | ✅ 更新展示名 + 昵称历史，不拆分身份 |
| 两个不同平台相同昵称 | ✅ `youtube:` 与 `bilibili:` 不合并 |
| 同一主播多场不同 YouTube 直播 | ✅ 场次分别关联同一 channelId |
| Bilibili 同一主播 UID 对应直播间 | ✅ 使用 anchorUid；缺失时 room fallback |
| 按主播搜索 / 全部主播搜索 | ✅ 范围接口与 UI |
| 各主播独立发言/付费/币种 | ✅ A USD 5 / B USD 10；lifetime USD 15 |
| 旧库迁移（v4→v5） | ✅ Bilibili room fallback；YouTube unresolved；mock simulated |
| 平台数据到期清理后的关联一致性 | ✅ 清理只删原文/badge/金额显示/过期昵称；关系计数/稳定 ID/合计保留 |
| AI 分析包主播上下文 | ✅ `broadcaster_context` / `lifetime` / `other_broadcaster_count` |
| 修改到新本地目录 | ✅ 迁移成功，位置记录更新，运行时同端口切换 |
| 创建新的空数据空间 | ✅ 新库 schema=6、业务表 0；旧目录保留 |
| 软件重启后仍使用新目录 | ✅ 位置记录读取；目标存在且含数据库才使用 |
| 新目录无权限 / 空间不足 | ✅ 注入 `statfs` 与写探测错误路径 |
| 复制中断 / 迁移失败回滚 | ✅ 注入 `afterMove` 失败后回滚到原目录，原数据可用 |
| 外接目录暂时不可访问 | ✅ 启动器报不可用，不创建空库 |
| 中文/日文路径 | ✅ 路径按 UTF-8/绝对路径处理，未做路径拼接删除 |
| 迁移前后记录数量一致 | ✅ 旧/新 3/12/4/8/5/2 完全一致，integrity ok |
| 清空记录但保留设置 | ✅ 设置/凭据/位置记录/backups/无关文件保留 |
| 恢复出厂设置 | ✅ 设置默认、凭据/日志/缓存/导出删除；backups/无关文件保留 |
| 取消 / 确认文字错误 | ✅ 前端禁用 + 服务端 400 |
| 直播正在记录 | ✅ 设置页禁用 + 服务端 409 |
| 清理后数据库可初始化 | ✅ 重建运行时、schema=6、空库可服务 |
| 旧数据不会从缓存重新出现 | ✅ 观众页为空；服务端重建运行时 |

## 13. 多直播并发与 Top 100 专项验证（v0.6.0）

### 12.1 自动化结果

- 全量：**296 passed / 0 failed / 约 24.5 秒**。
- `tests/integration/session-multi.test.mjs`：
  - 两个独立 adapter/session 同时运行，A/B 事件分别归属；
  - 同一 YouTube 观众在两个主播时全局身份 1 行、`viewer_broadcasters` 按主播独立；
  - 同一房间重复启动返回 duplicate，不新增 session；
  - 停止 A 后 B 继续写入；B 连接失败只结束 B；
  - A/B 各交错写入 100 条相同 `external_id`，两场各 100 条且重复投递被忽略；
  - 新 manager `recoverInterrupted()` 把残留 live 标为 interrupted，recordings 为 0；
  - 122 位有效观众 → 返回 100 行，rank 1–100；同分按 UID 稳定排序；同名不同 UID 两行；搜索保留 rank。
- `tests/integration/live-api-multi.test.mjs`（本地假 YouTube 双直播）：
  - 两场同时 201 连接，`/api/live/recordings` count=2；
  - 事件 A 131 / B 13，`wrongSession=0`；
  - 关闭浏览器 SSE 连接后两场仍为 live/connected；
  - 共享观众在两个主播的 scope 各 1 条、全局 2 条、broadcasters=2；
  - 重复 A 409 `SESSION_DUPLICATE_ROOM`；
  - Top 100：total 123、returned 100、rank/同分稳定、搜索；
  - 停止 A 后 B 仍 connected 且收到新事件；
  - 停止 B 后 recordings 0；重启后残留 live 为 interrupted，不自动新建。
- `tests/unit/live-multi-ui.test.mjs`：前端 API/令牌/容器/无 innerHTML、无旧单场轮询。
- `tests/unit/launcher.test.mjs`：控制台默认英文、`--lang` 覆盖、多场状态行。

### 12.2 无头浏览器 UI 验证

`scripts/verify-live-ui.mjs` 对 3 个模拟运行场次执行：**10/10 通过**。

> 最后一次完整运行后又增加了“排行榜刷新时保持 scrollTop”的改进；该改动由 `live-multi-ui.test.mjs` 静态守卫覆盖，最终复跑时本机无头浏览器未能再次启动，因此没有重新做浏览器滚动实测。

| 检查 | 结果 |
| --- | --- |
| 3 个标签渲染，默认选中最后一场 | ✅ |
| 新建记录按钮固定可见 | ✅ |
| Top 100 有 100 行且容器可滚动 | ✅ |
| 切换标签后 Hero 标题变化 | ✅ |
| 每场排行榜独立读取 | ✅ |
| 搜索 “Top Viewer” 只剩 1 行且保留 rank | ✅ |
| 点击观众跳转带 `broadcaster=` 的档案 URL | ✅ |
| 离开再回直播页仍显示 3 场 | ✅ |
| 390px 新建按钮可见、无横向溢出 | ✅ |
| 390px Top 100 仍可滚动 | ✅ |

### 12.3 真实直播并发结果（2026-11-09）

| 场景 | 结果 |
| --- | --- |
| 两个真实 YouTube 直播 | 2/2 connected；80 / 63 事件；`wrongSession=0`；重复启动 409；停 A 后 B connected（聊天安静，20s 无新消息） |
| YouTube + Bilibili room 6 | 2/2 connected；76 / 11 事件；`wrongSession=0`；停 A 后 B +1 事件并 connected |
| 3 场（2 YouTube + Bilibili room 6） | 3/3 connected；85 / 66 / 6 事件；`wrongSession=0`；停 A 后剩余 2 场 connected，B +1 |
| 构建后 EXE asInvoker 副本 + 3 场真实直播 | 3/3 connected；73 / 67 / 5 事件；`wrongSession=0`；重复启动 409；停 A 后剩余 2 场 connected |

脚本：`scripts/verify-live-multi.mjs`；只输出聚合，不输出标题/昵称/正文；数据目录结束后删除。

### 12.4 未完成

- 没有在真实直播中恰好观测到“同一 Channel ID 出现在两个主播”，该身份关系由自动化 SQLite/HTTP 测试覆盖。
- 真实 Bilibili 本轮仅收到普通弹幕，未观测礼物/SC/大航海。
- 未做 10+ 场、数小时压力与内存增长测试。
- 运行中标签不能关闭/隐藏；必须先停止。此行为有意，避免静默停止或误导。

## 14. 直播历史管理与搜索专项验证（v0.7.0）

### 13.1 自动化结果

- 全量：**318 passed / 0 failed / 约 25.0 秒**。
- `history-management.test.mjs`：
  - 三场同时记录，停止 A 后 A 为 `ended/end_reason=user`，事件保留；B 继续接收新事件；C 未受影响；重复停止 409；
  - 同房间重新开始创建新 session id，旧场次保持 ended；
  - 归档写入 `archived_at`、默认列表隐藏、`archivedOnly` 可见；关闭重开文件数据库后仍归档；live 与仍有 adapter 时拒绝；取消归档恢复；
  - 删除 A 后：A 专属观众删除、共享观众仍保留且计数=剩余场次、`viewer_broadcasters` 仅剩有效主播、其他场次完整；删除 D 后其唯一 broadcaster 被清理；`focused` 观众仅计数归零；
  - 该场 `ai_packages` 行与导出 ZIP 删除，其他场次 ZIP 保留；
  - 缺少 `confirm`、live、内存仍有 adapter 三种守卫；
  - SQLite 触发器模拟删除失败 → 事务回滚，场次/事件/观众/币种完全不变；移除故障后删除成功；
  - 归档场次可永久删除。
- `history-search.test.mjs`：
  - 主播显示名/稳定 ID、标题的中文/日文/英文/混合匹配；
  - 观众昵称同时匹配 `bilibili:9002` 与 `youtube:UC_VIEWER` 两个身份，消息数正确；历史昵称仍解析到同一稳定身份并返回其全部场次；
  - 稳定 ID 搜索只命中该身份；匿名消息不产生观众结果；
  - 平台/状态/日期/归档组合；隐藏归档计数；`%`/`_` 字面匹配；分页 4+4+2 稳定；1200 场/12000 事件：观众搜索约 200ms、标题 < 400ms（断言 800/400ms）。
- `history-api.test.mjs`：HTTP 搜索/筛选、归档/取消、`/api/sessions/:id/stop` 与 `/api/live/recordings/:id/stop` 共用行为、重复停止 409、删除 400/409/200、观众下钻、删除后 404 且其他场次保留。
- `history-ui.test.mjs`：列表/详情共用实现、搜索不读 `/api/events`、删除确认字段、DELETE 客户端、无 innerHTML 赋值、settings 复用共享 modal、响应式/菜单 CSS、键盘、路由/事务守卫、三语键。

### 13.2 浏览器 UI 验证

`scripts/verify-history-ui.mjs`：**27/27 通过**（模拟夹具，真实 Chromium）。

| 检查 | 结果 |
| --- | --- |
| 列表 6 行、归档默认隐藏 | ✅ |
| 标题搜索（中英混合）与匹配原因 | ✅ |
| 观众昵称搜索返回两个平台身份、UID 不同 | ✅ |
| 点击观众行进入详情 `?viewer=`，显示本场发言 | ✅ |
| 主播名称搜索与原因 | ✅ |
| 观众 + 平台筛选组合 | ✅ |
| 包含归档显示归档 chip；取消归档恢复 | ✅ |
| 归档行只显示 Unarchive/Delete | ✅ |
| live 行只显示 Stop | ✅ |
| 停止确认说明平台直播可能继续 | ✅ |
| 停止后状态即时变为 Recording stopped | ✅ |
| 删除按钮初始禁用，勾选后可用；确认框含主播/标题/日期 | ✅ |
| 删除后列表与搜索无结果 | ✅ |
| 详情页菜单归档、提示卡 | ✅ |
| 详情删除后返回列表且无结果 | ✅ |
| Enter 打开菜单、ArrowDown 聚焦、Esc 关闭并返回焦点 | ✅ |
| 390px 无横向溢出、菜单在视口内 | ✅ |
| 黑暗 + 中文（直播历史）正常 | ✅ |

截图：`docs/screenshots/history-*.png`（7 张，v0.7.0）。

### 13.3 打包 EXE 验证

`scripts/verify-exe-history.mjs`：**19/19 通过**（`dist/LiveMemory.exe` 的 asInvoker 临时副本；真实 v6 数据库）。

| 检查 | 结果 |
| --- | --- |
| 真实 schema 6 数据库启动 EXE → schema 7，4 场历史保留 | ✅ |
| 打包 EXE 历史页渲染 | ✅ |
| 观众搜索（2 场） | ✅ |
| 归档后默认隐藏；包含归档可见 | ✅ |
| EXE 内启动模拟直播 → 历史显示 Live → 停止 → Recording stopped | ✅ |
| 停止后 `/api/live/recordings` 为 0 | ✅ |
| 删除确认含主播/标题，初始禁用 | ✅ |
| 删除后 session 404，专属观众 404 | ✅ |
| 删除共享观众的其中一场 → 观众仍保留，sessionCount=1，消息 2、付费 1 | ✅ |
| 关闭并重启 EXE：schema 7、无运行任务 | ✅ |
| 归档状态重启保持 | ✅ |
| 删除数据重启后不复活 | ✅ |
| 重启后观众搜索仍可用 | ✅ |

### 13.4 真实场景边界

- 本轮**没有**进行新的真实 Bilibili/YouTube 网络采集；上述“真实”仅指真实 SQLite、真实 HTTP、真实打包 EXE 与真实浏览器。
- 未验证：真实 UAC 同意、真实文件夹选择器、真实平台长期运行、M6 AI 导入后的删除联动、百万级数据量。
- 删除测试全部使用 `tests/.tmp` 下的独立数据库，未触碰用户真实记录。

## 15. AI 文件往返专项验证（v0.8.0）

| 项目 | 方法 | 结果 |
| --- | --- | --- |
| 完整报告 | `demo-ai.mjs` + `verify-ai-ui.mjs` | ✅ 摘要 / 5 话题卡 / 4 情绪点 / 3 片段 / 来源 / 证据展开 |
| 部分导入 | 同上 | ✅ 标记 Incomplete、缺失批次、按批卡片，不显示合并报告 |
| 等待导入 | 同上 | ✅ 文件/粘贴入口、空报告状态、批次提示词 |
| 粘贴导入 | 同上 | ✅ 预检查显示场次/任务/批次/Schema/覆盖 → 确认 → 报告 |
| 文件上传 + 重复 | 同上 | ✅ DataTransfer 上传真实 JSON 文件，识别 Already imported |
| 新版本 | 同上 | ✅ 版本提示 → Import as new version → 报告显示 version 2，旧版本保留 |
| 非法 JSON | 同上 | ✅ 字段 `(root)` + 原因 + 修复建议，不出现导入按钮 |
| 历史详情 | 同上 | ✅ AI 摘要卡 + View full report → 同场报告 |
| 黑暗/中文/390px | 同上 | ✅ 无横向溢出，截图 `ai-report-dark-zh-390-v080.png` |
| 打包 EXE | `verify-exe-ai.mjs` | ✅ 14/14：v7→v8、3 批、粘贴导入、汇总、报告、重启保持 |
| EXE 回归 | `verify-exe-history.mjs` | ✅ 19/19：v6→v8、历史搜索/归档/停止/删除 |
| 真实 AI | — | ⬜ **未调用**；只验证 Schema 合法合成结果 |

> 上述 AI 结果均由真实导出的包元数据构造，不是任何真实 AI 服务的输出。

## 16. Bilibili 直播生命周期专项验证（v0.8.1）

### 16.1 自动化

- 全量：**386 passed / 0 failed / 约 50–75 秒**（`node --test --test-isolation=none`）。
- `tests/unit/bilibili-lifecycle.test.mjs`：
  - PREPARING + 1 次有效离线 → 结束一次，`endQuality=event`；
  - 两次连续离线 → 结束，`endQuality=poll`；
  - 长时间无弹幕但 `live_status=1` → 不结束；
  - 超时 / 429 / 无效状态 → 不结束，持续退避；
  - PREPARING 后 LIVE → 取消结束，保持 live；
  - 其他房间 PREPARING、停止后旧帧、重复 PREPARING → 不结束/不复活；
  - PREPARING 后收到不同 `live_key`/`live_time` 的 LIVE、重连 `live_time` 变化 → 结束旧场次；
  - 重连抖动不重置离线确认计数；
  - 轮播 `live_status=2` → 结束，`platformStatus=carousel`。
- `tests/integration/live-lifecycle.test.mjs`：
  - 三场同时记录，A 平台结束只结束 A，B/C 继续；
  - 结束前写入的事件保留，结束后旧回调不再写入；
  - 手动停止 vs 平台自动结束的 `end_reason` 与平台状态不同；
  - 重复结束只结束一次；
  - 同一房间下播后快速重开创建新场次，旧回调不能写入新场次。
- `tests/integration/platform-status-recovery.test.mjs`：
  - 启动恢复 `ended_at` = 检测时间，不使用最后弹幕时间；
  - 历史修复只处理 shutdown/startup_recovery，不改编排时间，不写未知 `platform_ended_at`；
  - 429 失败保留 NULL 下次重试；修复后幂等；当前 live 不污染旧场次。
- `tests/integration/platform-status-migration.test.mjs`：v8→v9、新列/索引、旧行 NULL、
  重复迁移无操作、新库直接 v9。
- `tests/unit/bilibili-status-api.test.mjs`：0/1/2、缺字段/非法值、429、-352。
- `tests/unit/bilibili-service.test.mjs`：未开播/轮播创建前拒绝。
- `tests/unit/live-status-ui.test.mjs`：绿色 Live 不会出现在已下播状态；三语键；UI 结构。
- `tests/unit/session-status-serialization.test.mjs`：API/摘要/历史搜索字段与固定时长。

### 16.2 打包 EXE / 浏览器

| 检查 | 方法 | 结果 |
| --- | --- | --- |
| EXE 启动、schema 9、版本 0.8.1 | `scripts/verify-exe.mjs` | ✅ 10/10 |
| 真实 v6 数据库 → schema 9、历史/停止/删除/重启 | `scripts/verify-exe-history.mjs` | ✅ 19/19 |
| 已下播不再显示绿色 Live | `scripts/verify-live-status-ui.mjs` | ✅ 21/21 |
| 未知平台结束时间显示 Unknown + 说明 | 同上 | ✅ |
| 自动下播详情/手动停止详情/固定时长 | 同上 | ✅ |
| 中文生命周期文案 | 同上 | ✅ 截图 `live-status-history-v081-zh.png` |
| 390px 黑暗主题无横向溢出 | 同上 | ✅ 截图 `live-status-history-v081-dark-390.png` |

### 16.3 真实 Bilibili

| 检查 | 结果 |
| --- | --- |
| `get_info` 真实状态 0/1/2 | ✅ `22014628=0`、`6=1`、`5440`/`22637261`=2 |
| 高频 `getInfoByRoom` 风控 | ✅ 匿名返回 `-352`，轮询改用 `get_info` |
| 在线房间 25 秒无 LIVE 事件 | ✅ 证实必须轮询 |
| 离线房间 20 秒无 PREPARING | ✅ 证实“连接/无弹幕”不能推断状态 |
| 4 个真实房间 20 分钟并发 | ✅ 4/4 保持 live，170 条真实事件，无误结束 |
| 真实数据库副本 v8→v9 + 历史修复 | ✅ 问题行 `22014628` 标为 ended、结束时间 NULL/unknown、`ended_at` 与 2951 条事件不变、YouTube 行不动 |
| 真实“直播中→下播” | ⬜ **未捕获**；不能声称完全验证 |

> 真实房间测试只写 `tests/.tmp` 下的临时数据库，未触碰用户 `E:\新建文件夹` 的真实数据。

## 20. 长期观众记忆（M7 / v0.9.0）

### 20.1 自动化

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/memory-model.test.mjs` | 话题归一化（大小写/空格/标点/emoji、CJK 保留）、去重键按 kind 区分、文本清理、证据去重、差异（新增/变更/确认/删除/不变）、180 天过时规则、分组 |
| `tests/unit/memory-engine.test.mjs` | 新增去重、stated/inferred 升降级、兴趣-反感矛盾、supersede 历史、确认复活过时、拒绝确认已替换、同键冲突跳过、未知目标跳过、uncertain、outdated、人工确认/忽略/忘记/恢复、禁止复活 |
| `tests/unit/memory-ui.test.mjs` | 页面字面 key 三语存在、状态/可信度/类型标签、禁止 innerHTML、页面与导航注册、导航图标、协议常量与 Schema 一致、三语提示词内容、CSS 只用 tokens |
| `tests/integration/memory-local-merge.test.mjs` | 首次 V1、第二场 V2、三场 V3、重复合幂等、兴趣停止提及标过时（不转 dislike）、主播隔离、无分析/无主播/无场次报错 |
| `tests/integration/memory-ai-workflow.test.mjs` | 包结构/映射、导入新增+证据解析、重复导入、需新版本、乱序批次与缺失批次、未知观众、stated 无证据拒绝、inferred 无证据降级、坏 JSON/旧 Schema/错协议、越界 seq/跨批次/陌生事实 id、跨场 supersede、矛盾双方、中日英原文 |
| `tests/integration/memory-privacy.test.mjs` | 删除记忆 + 墓碑拒绝旧包、删除后新包重建、本地合并不复活、主播隔离删除、原文清理降级、删除场次清包与证据降级、过期清理预览/执行、清空数据覆盖记忆表 |
| `tests/integration/memory-migration.test.mjs` | v9→v10 真实升级、旧数据不变、部分唯一索引、重复迁移无操作、新库 v10 |
| `tests/integration/memory-api.test.mjs` | HTTP 全流程：状态/总览、无分析 409、预览不写、应用、人工确认、回滚、任务创建/下载/指令、导入预览/导入/重复、错误 JSON 422、清理预览、删除确认 |

### 20.2 手工 / 浏览器（本轮结果）

| 检查 | 结果 |
| --- | --- |
| `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` | ✅ 450 passed / 0 failed |
| 记忆工作台真实渲染、合并预览、分组、证据、版本、暗色、390px | ⬜ **未执行**：本机应用控制策略终止无头 Edge/Chrome（Edge `-2147483645`、Chrome `-36863`） |
| `scripts/verify-memory-ui.mjs` | ⬜ 已编写，等待可运行浏览器的环境 |
| 打包 EXE（v0.9.0、schema 9→10） | ⬜ 未构建 |

> 不把未运行的浏览器/EXE 检查写成通过。

## 21. 自动直播监听（P7 / v0.10.0）

### 21.1 自动化

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/monitoring-bilibili-detector.test.mjs` | 房间号/URL/`blanc` 解析、非法输入拒绝、短号→真实房间号、主播身份、live/offline/carousel、429/-352/404/协议/网络错误映射 |
| `tests/unit/monitoring-discovery.test.mjs` | 频道 URL / @handle / Channel ID / 视频链接解析、播放列表/剪辑/陌生域拒绝、`externalId` 优先于推荐频道、live/upcoming/ended/VOD/offline/owner mismatch/consent、RSS 时间窗与频道过滤、抖动/退避边界、公开状态派生、错误分类、摘要计数 |
| `tests/integration/youtube-monitor-detector.test.mjs` | 真实 HTTP 形状的固定 HTML：handle/频道/视频反查、单次 `/live` 检测、429/网络/restricted、结构损坏 → RSS + watch 页确认、RSS 不单独判定直播、owner mismatch 拒绝 |
| `tests/integration/automatic-monitoring.test.mjs` | 目标持久化、离线等待、开播创建普通 session、重连不新建场次、平台确认关播后回到 waiting、第二场新 session、失败退避到 error、429 `Retry-After`、暂停/恢复/删除语义、记录中禁止删除、多目标独立、重启恢复、M6 分析包导出回归 |
| `tests/integration/monitoring-migration.test.mjs` | 真实 v10→v11、旧场次不变、新列/表/唯一约束、重复迁移无操作、新库直接 v11 |
| `tests/integration/monitoring-api.test.mjs` | HTTP：添加/重复 409/列表/状态摘要/立即检查/暂停/暂停时检查 409/恢复/场次列表/删除确认/删除、重启恢复目标 |
| `tests/integration/youtube-auto-monitoring.test.mjs` | 真实 detector + 真实匿名聊天 adapter + 真实 SessionManager：检查→开播→记录→聊天入库→聊天结束→目标 waiting→第二场新视频新 session→目标场次列表 2 条 |
| `tests/unit/monitoring-ui.test.mjs` | 监听页字面三语 key、全部状态/错误码标签、监听 Tab 与手动 Tab 分离、无 innerHTML、状态 CSS、只用 tokens、窄屏规则 |

### 21.2 覆盖矩阵（任务要求）

| Bilibili | 覆盖 |
| --- | --- |
| 未开播等待 | ✅ 状态 waiting + 下次检查 |
| 开播检测 | ✅ fake `liveStatus=1` |
| 自动连接/开始记录 | ✅ 真实 `SessionManager` + fake adapter |
| 关播检测/自动结束 | ✅ adapter `onEnd` + session ended |
| 下一场自动开始 | ✅ 同一目标第二个 session |
| 网络断线恢复 | ✅ reconnecting 不改变 session；错误不退避成关播 |
| 平台接口异常 | ✅ 网络/429/协议错误 |
| 多直播间同时监听 | ✅ 两目标独立状态 |
| 真实平台长跑 | ⬜ 未执行 |

| YouTube | 覆盖 |
| --- | --- |
| 频道 URL / @handle / Channel ID | ✅ 解析 + HTTP 添加 |
| 无直播 / 预定 / 正在直播 / 已结束 | ✅ 固定页面 fixture |
| 视频 ID 提取 | ✅ owner 校验 |
| 新直播发现 / 旧直播不重复 | ✅ 两场端到端不同 video id |
| 频道页面异常 | ✅ 结构损坏 → RSS 回退；空 feed → 显式错误 |
| 限流和退避 | ✅ 429 `Retry-After` |
| 聊天不可用 | ✅ 错误码映射与可见 error（单元/状态机覆盖；未接真实样本） |
| 多频道同时监听 | ✅ 多目标独立调度（Bilibili 为主，YouTube 解析/检测独立） |
| 真实 YouTube 页面 | 🟡 2026-11-10 只读实测 1 个频道（Lofi Girl）解析成功；不等于长期稳定 |

| 通用 | 覆盖 |
| --- | --- |
| Tab 持久化 | ✅ 目标 Tab 由 `monitor_targets` 驱动，不因 session 结束消失 |
| 软件重启恢复 | ✅ HTTP 测试真实重启；启动错峰 |
| 暂停与恢复 | ✅ |
| 重复添加目标 | ✅ 409 `MONITOR_TARGET_EXISTS` |
| 重复开播事件 | ✅ 平台状态机 + 同一 session |
| 网络重连不错误分场 | ✅ 连接状态与 session 分离 |
| 自动与手动共存 | ✅ 手动场次 tab 与监听 tab 分开；重复房间被拒绝 |
| 数据库迁移 | ✅ v10→v11、v1→v11、旧库不变 |
| M6/M7 回归 | ✅ 自动场次导出 `livememory-analysis-v1`；普通 sessions 表 |
| Windows 构建/UI | ⬜ 见 §21.3 |

### 21.3 真实浏览器与构建

| 检查 | 结果 |
| --- | --- |
| 自动监听页面真实渲染/截图/390px | ⬜ **未执行**：本机策略仍终止无头 Edge/Chrome |
| `scripts/verify-monitoring-ui.mjs` | ⬜ 未编写（本轮只有静态 UI 检查） |
| 真实 Bilibili「开播→关播→再开播」 | ⬜ 未捕获 |
| 真实 YouTube 长跑 | ⬜ 未执行（仅少量只读页面解析） |
| 打包 EXE | 结果见 `docs/STATUS.md`（本轮实测） |

> 自动监听没有下载视频/音频；网络测试只使用本地假网页或固定 fixture，真实 YouTube 仅 1 个频道、共约 5 次只读请求。

## 23. AI 分析输出语言与报告翻译（v0.13.2 / schema 14）

### 23.1 自动化

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/ai-translation.test.mjs` | 只收集自然语言展示字段；`topic`/ID/状态/certainty/版本/证据/时间/金额不进入翻译项；缓存只改文本；stale hash 不应用；original/missing/partial/complete/failed/running 状态；控制字符清洗 |
| `tests/unit/ai-translation-ui.test.mjs` | 报告语言选择器、原文/翻译 chip、费用提示与勾选、真实进度、部分失败/重试、无 Provider、显示原文、`textContent`（无 `innerHTML`）；三语键与占位符 |
| `tests/integration/ai-report-translation.test.mjs` | A 日语报告→中文展示、原文/日文证据不变；B 缓存复用（第二次同语言 0 请求）；C 中文→英文→中文缓存；D 部分失败只重试失败段；E 新结果版本不复用旧翻译；F 长期事实/摘要翻译但 `topic`/ID/certainty/版本/记忆行不变；G 删除记忆清理翻译墓碑；H 证据清理不伪造；I 无配置/无 Key/无 consent/网络失败不影响原报告；J Schema 1.1.0 旧报告可翻译；K Session 与 Memory 使用同一 locale 与提示词 |
| `tests/integration/ai-translation-migration.test.mjs` | v13→v14 只新增表/索引、历史行不变、重复迁移无操作；翻译随场次级联 |

### 23.2 本轮实测

```text
tests 649
pass  649
fail  0
duration ≈ 155s
```

- 更新 schema 版本断言：`ai-api`、`memory-api`、`ai-migration`、`memory-migration`、`monitoring-migration`、`platform-status-migration`、`migration-emotes`、`broadcaster-identity`、`history-management`。
- **未执行**：真实付费 Provider 翻译、真实浏览器窄屏截图、正式 EXE（未重建）、真实生产库 v13→v14 迁移。
- 所有测试使用 `tests/.tmp` 隔离目录与 Mock fetch；未读取或修改用户真实数据库。

### 23.3 验收映射

| 要求 | 覆盖 |
| --- | --- |
| A 日语弹幕中文输出 | `ai-report-translation` 的 Session/Memory locale 子测试 + Mock 日文报告→中文 |
| B 混合语言日语输出 | Prompt v13.2 规则 + 同一 locale 子测试；Provider 回答为 Mock，不代表真实模型质量 |
| C 已有日语报告切中文不重跑 | 断言 `ai_results`/`ai_job_messages`/`ai_jobs.usage_json`/事实行不变 |
| D 中文→日语→中文缓存 | 中文→英文→中文等价覆盖；同语言 POST 不新增请求 |
| E 长期画像一致 | 事实 ID/topic/certainty/状态/版本/记忆行前后完全一致 |
| F 翻译中断 | 失败/中断保留已完成段落；原报告可读；可重试 |
| G 原始报告更新 | 新 `ai_results` 版本 → 旧 session 翻译不应用 |
| H 证据已清理 | `contentAvailable=false`/`purged=true`，不伪造 |
| I 无 Key/Provider 失败 | 400 结构化错误、网络失败 run= failed、原报告不变 |
| J 旧报告/三语/窄屏/EXE | Schema 1.1.0 已测；三语静态已测；窄屏/EXE 未执行 |


## 22. 统一分析与长期记忆（P8 / v0.11.0）

### 22.1 自动化

| 文件 | 覆盖 |
| --- | --- |
| `tests/integration/unified-analysis-memory.test.mjs` | A 五场每场一句话（客观场次/发言/最近时间、语义逐步积累、问候不生成兴趣）；B 普通问候（version 0、无事实、覆盖 no_semantics）；C 单条有效信息（stated + 证据 seq）；D 300 位低活跃观众（两批、全部覆盖、无 Top N、任务覆盖完成、300 个记忆头）；E 300 观众跨 6 批（每位只在一个记忆批次、全部摘录随行、乱序导入、重复导入幂等、部分覆盖）；缺少某观众更新 → `MEMORY_VIEWER_UPDATE_MISSING` 阻塞 |
| `tests/integration/ai-batching.test.mjs` | 消息边界、seq→event 完整映射、乱序/缺失批次、汇总任务；仍全部通过 |
| `tests/integration/ai-import.test.mjs` | 单批导入、证据、重复/新版本、回滚、旧包、清理；仍全部通过 |
| `tests/integration/ai-api.test.mjs` | HTTP 任务/包/预览/导入/版本/汇总/报告；schema 1.2.0、memory 覆盖状态 |
| `tests/integration/memory-local-merge.test.mjs` | 导入先建 version 0 客观头，再本地合并 version 1；原有 M7 规则 |
| `tests/integration/memory-migration.test.mjs` | v9→v12；旧数据不变；新表；重复迁移 |
| `tests/integration/monitoring-migration.test.mjs` | v10→v12；监听目标与统一记忆表共存 |
| `tests/unit/ai-prompts.test.mjs` | 三语提示词含 batch/aggregate/memory 规则、`viewer_memory_updates`、schema 1.2.0、prompt m6.2 |
| `tests/unit/memory-ui.test.mjs` | 独立记忆页已移除、旧链接进入 AI 分析；观众面板禁止 innerHTML；tokens |
| `tests/unit/i18n.test.mjs` | 三语键/占位符一致（含新增 memory 预览/客观历史/错误原因） |

### 22.2 关键验收对应

| 任务要求 | 结果 |
| --- | --- |
| 一次导出/一次 AI/一次导入 | ✅ 同一 result 内 `session_topics` + `viewer_memory_updates`；测试 A/C |
| 所有可识别观众 | ✅ 300 位低活跃观众全部覆盖；无 Top N/最低发言 |
| 低频观众跨场积累 | ✅ 五场一句话：场次 5、发言 5、语义事实逐步增加 |
| 只有礼物/SC | ✅ 客观历史接口与覆盖路径；真实平台礼物样本未做 |
| 已有画像进入上下文 | ✅ `memory_context.viewers[].memory`，单测/流程覆盖 |
| 分批不拆散观众 | ✅ 每位观众一个记忆批次、全部摘录随行 |
| 缺少观众更新 | ✅ 阻塞导入并给出路径 |
| 重复导入 | ✅ duplicate，不重复写入/覆盖状态不变 |
| 独立工作流移除 | ✅ 页面/导航/文件删除；旧链接到 AI 中心 |
| 真实 AI 返回统一 JSON | ⬜ **未执行**（只有合成样本） |
| 真实浏览器 UI | ⬜ **未执行**（本机策略阻止） |
| 打包 EXE | ⬜ 构建结果见 STATUS，运行验收未完成 |

### 22.3 未验证边界

- 真实 AI 是否稳定为每位观众返回条目、是否正确引用 viewer_excerpts seq；
- 数千观众真实大场的内存/包大小/导入耗时；
- 真实浏览器渲染、暗色、390px；
- 旧 M7 任务数据在真实用户库中的只读查看（自动化只覆盖表结构）。

## 23. 观众档案主播范围补丁（v0.11.1）

| 场景 | 测试 | 断言 |
| --- | --- | --- |
| 单主播 | `viewer-broadcaster-scope` / `viewer-scope` | 只返回该主播；详情隐藏下拉；`broadcasterCount=1` |
| 双主播 | 同上 | 只返回两位实际主播，不含第三位 |
| 多主播 | 同上 | 三位实际主播全部显示，无全局列表泄漏 |
| 无关联主播 | 同上 | `profile.broadcasters=[]`；`resolveDetailScope→null`；UI 显示空状态 |
| 跨平台同名 | `viewer-broadcaster-scope` | YouTube 与 Bilibili 同名观众各自只有自己的主播，ID 不合并 |
| 仅礼物互动 | 同上 | `paymentEventCount=1`、`messageCount=0`、`sessionCount=1`，仍属于该主播 |
| 无关 scope | 同上 | `buildViewerProfile(...,{broadcasterId: unrelated})` 返回 `scope.kind='none'` |
| 无效/已删除 scope | `viewer-scope` | 回退到当前有效或第一个关联主播，绝不回退“全部主播” |

全量结果：**495 passed / 0 failed**（约 80 秒）。真实浏览器渲染仍未验收。

## 24. 自动 AI 分析（v0.12.0）

### 24.1 自动化测试（Mock transport / 本地 HTTP）

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/auto-client.test.mjs` | 纯 JSON/围栏/前后说明提取；数组拒绝；滑动窗口；匿名请求头；JSON mode；429 `Retry-After`；5xx；timeout；空 content；非 JSON 响应 |
| `tests/unit/auto-prompt.test.mjs` | 批次契约列出每位观众 ID 与证据 seq；汇总契约禁止记忆更新；上下文预算错误；修复消息保留原包与错误列表 |
| `tests/integration/auto-analysis.test.mjs` | 单批成功；3 批 + 汇总；primary 失败→备用；全失败不写结果；一次 Schema 修复；错误证据拒绝；第 2 批失败保留第 1 批并恢复；重复点击 409；取消后恢复；重启 interrupted 后恢复；汇总失败保留全部批次；失败不覆盖旧记忆；重复导入 duplicate |
| `tests/integration/auto-api.test.mjs` | `consent` 400；202；运行中 409；状态/取消；超过 12 批 422 且不创建 job；手动 preview/import 仍可用 |
| `tests/unit/ai-ui.test.mjs` | 自动按钮/阶段/取消/同意/详情；三语精确错误文案；无 `alert()`、无 `innerHTML`；手动控件仍存在；配置里不含未验证 provider |

全量结果：**525 passed / 0 failed**（约 93 秒，2026-11-11）。

### 24.2 真实匿名 API 测试（非自动化，需外部网络）

本轮在开发机用临时脚本执行（未提交，避免 CI/自动化意外发出公共免费请求）；结果与时间见
`docs/archive/ANONYMOUS_AI_RESEARCH.md`。

| 场景 | 结果 |
| --- | --- |
| OVH `gpt-oss-20b` 基础/JSON/多语言 | ✅ 200，真实模型回答 |
| OVH 真实 LiveMemory 包（3 观众） | ✅ `complete`、`semantic=3`、`source=auto`，证据 seq 正确 |
| OVH 真实跨场次记忆（画画→吉他） | ✅ 旧事实 `superseded`，新增“吉他”与“最近不怎么画画了” |
| Murakumo | ❌ 503/502；无有效回答 |
| llmfaucet | ❌ DNS NXDOMAIN |
| LLM7 | ❌ 官方要求 Token；未集成 |
| Pollinations 真实包 | ❌ HTTP 400；未集成 |

### 24.3 未验证

- 真实浏览器渲染/截图、暗色、390px；
- 打包 EXE 的出站网络行为；
- 数千观众/数万消息大场的实际耗时与免费限流；
- 第二个通过完整 LiveMemory 包的匿名 provider。

## 25. 真实故障修复回归（v0.12.1）

### 25.1 根因复现（真实样本，离线复制，不修改用户库）

| 证据 | 结果 |
| --- | --- |
| 自动 batch 1（25 观众、33 消息、`max_tokens=9250`、`json_object`） | HTTP 200，169.5 秒，`prompt_tokens=44682`，`completion_tokens=9250`，`finish_reason=length`，重复字段名，JSON 不完整 |
| 同一 batch 改 `json_schema` | HTTP 200，72 秒，`finish_reason=stop`，`completion_tokens=2014`，JSON 有效；但 2 个其他批次观众被写入、2 个本批观众缺失 |
| 批次 `viewer_context` vs `memory_context` | batch 1：32 vs 25；batch 2：32 vs 22；batch 3：23 vs 5（跨批次观众可见） |
| 手动 52 人新提示词（OVH） | 96.5 秒，`prompt_tokens=75516`，`completion_tokens=2907`，49/52 更新；3 位缺失，1 个未知 profile ID |

### 25.2 场景矩阵

| 场景 | 验证方式 | 结果 |
| --- | --- | --- |
| 3 位观众 | Mock 单批 | ✅ 3/3，事务导入 |
| 10 位观众 | 真实 OVH 单批 | ✅ 10/10，14.4 秒，489 completion tokens |
| 25 位观众（原自动上限） | 真实 OVH 单批，紧凑格式 | ✅ 25/25，20.4 秒，751 completion tokens |
| 52 位观众 / 99 条消息（真实规模） | 真实 OVH 6 批 + 汇总 | ✅ `complete`，52/52，`missing_update=0`，7 条结果 |
| 100 位低活跃观众 | 本地集成，10 批 | ✅ 100/100，10 条批次结果 |
| 多批次 | 本地集成 + 真实 6 批 | ✅ 批次隔离、顺序、最终汇总 |
| 初始空档案 | 真实 52 人（`viewer_memories=0`） | ✅ 生成 52 个记忆头；语义 0（聊天只有问候/表情，未编造） |
| 已有长期记忆 | 既有 M7/P8 测试 + 自动跨场次测试 | ✅ 更新/确认/替代旧事实路径不变 |
| 中日英混合 | 既有 prompt 测试 + 真实日语包 | ✅ 三语说明、日语真实包通过；未做混合真实 API 样本 |
| 错误 ID | 手动 52 人测试（2 未知 + 2 缺失） | ✅ 阻塞、精确 gaps、不写库、不自动改 ID |
| 错误 ref | 单元 + 集成 | ✅ 越界/重复/缺失拒绝；缺失只做一次定向补充 |
| JSON 截断 | 集成（`finish_reason=length`） | ✅ `AUTO_OUTPUT_TRUNCATED`，不导入 |
| 429 / 超时 / 5xx | 既有 client 单元测试 | ✅ Mock 分类与重试/限流逻辑未变 |
| 零摘录观众（仅 Super Sticker） | 集成 + 真实包中存在 | ✅ 必须一条 `no_new_information`；定向提示词明确“no chat excerpts” |
| 手动 52/52 正确 JSON | 集成 | ✅ 一个事务导入，覆盖率 52/52 |

### 25.3 自动化结果

- 新增：`tests/unit/auto-assemble.test.mjs`、`tests/unit/ai-import-repair.test.mjs`、
  `tests/integration/auto-compact.test.mjs`、`tests/integration/manual-52-viewers.test.mjs`。
- 更新：`auto-client`（structured output、截断、退化）、`auto-prompt`（紧凑契约）、
  `auto-api`（maxBatches=30、310 观众 → 31 批 422）、`ai-prompts`/`ai-api`/`ai-import`
  （提示词版本 m6.3）。
- 全量：**545 passed / 0 failed**（约 77 秒，2026-11-11；
  `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`）。

### 25.4 未验证（必须保留）

- 用户手动分析实际使用的 AI 模型/服务；任意模型一次覆盖 52 位没有保证。
- 真实浏览器中的 gaps 列表、复制修复按钮、暗色、390px。
- Windows EXE 启动、出站请求、代理/防火墙/UAC。
- 1000+ 观众真实免费接口的耗时与限流；本轮未做高频压力测试。
- 新 `session.duration_seconds` 规则的真实汇总效果（未重新跑新包汇总）。

## 26. v0.13.0 单场/画像拆分与多 Provider（历史；v0.13.1 已移除手动/匿名入口）

> v0.13.1 删除匿名免费与手动 JSON 入口；下列 26.1 的“手动/匿名”用例作为历史记录保留，当前实现见 §27。

### 26.1 权限

- 手动 session：单包无 memory 文件；导入 `viewer_memory_updates` 非空被拒绝。
- 匿名免费：只接受 `mode=session`；不自动调用付费模型。
- API 免费：`api_free` 配置的 memory 请求返回 `AI_MEMORY_PERMISSION_DENIED`。
- 付费：无 `confirmBilling` → 400；无 `optInMemory`/`capabilities.memory` → 403。
- 单场成功/画像失败：session result 保留，status=partial；已导入画像批次保留。
- 预算：预计费用超过上限时在请求前停止，`ANALYSIS_BUDGET_EXCEEDED`且请求数=0。

### 26.2 Provider

- `tests/unit/v13-providers.test.mjs`：区域目录、OpenRouter free/paid/unknown、URL 私网/元数据、密钥加密与区域轮换、六层能力检测、OpenAI/Anthropic 协议差异、模型列表规范化。
- `tests/integration/v13-session-split.test.mjs`：Provider 公开目录、非法 URL/缺 Key、权限门。
- 真实 OpenRouter `/api/v1/models`：469 models / 15 free / 396 structured（2026-11-11）。
- 其他真实 Provider 生成：**阻塞，无 Key**。

### 26.3 任务与恢复

- `tests/integration/v13-memory-job.test.mjs`：memory-only 结果更新记忆，报告不显示为单场报告。
- `tests/integration/v13-memory-batches.test.mjs`：52 观众 / 99 消息 → 6 批；逐批导入 partial → complete，52/52 覆盖。
- `tests/integration/v13-api-runner.test.mjs`：Mock Provider 单场、付费画像、预算阻断。
- 既有 v0.12.1 auto 测试继续覆盖错误 JSON、截断、429/超时/5xx、缺观众/未知 ID/重复导入。

### 26.4 UI

- 三语字典键一致、无空值/占位符不一致。
- AI 页面无 `innerHTML`；Provider 设置卡无明文 Key 回显。
- 未在真实浏览器验收；EXE 未重建。
## 27. v0.13.1 单一 AI 入口与付费调度

### 27.1 审计与调度

- `tests/unit/ai-scheduler.test.mjs`：
  - 9 个 15ms 任务 / 并发 3：峰值 3，总耗时 <1s（证明没有旧 2 RPM 等待）。
  - 429：并发从 4 降到 2；另一个 Provider key 不受影响；该 key 等待 Retry-After。
  - 取消：排队请求与运行中任务都拒绝 `ANALYSIS_CANCELED`。
  - `retryDelayMs`：Retry-After 优先，指数退避 + 抖动边界。
- `tests/integration/v13-scheduler.test.mjs`：
  - 付费 Provider 首次 429 + `Retry-After: 0` → 第二次成功；`rateLimited=1`、请求数=2。
  - 30 观众 / 3 批 / 并发 3：峰值并发≥2 且≤3，覆盖 30/30。
  - 失败批次恢复：只重发失败批次，已导入批次不重复；4 次请求完成。
  - 跨场次顺序（2026-11-24 替代）：较新场次已写入后，旧场次仍可补录；可靠新状态不被覆盖，历史证据保留，旧错误任务可恢复。
- 大 job 包查询：`getJobPackage()` 精确查询，避免 `listPackages` 50 条上限导致 `ANALYSIS_PACKAGE_MISSING`。

### 27.2 Mock 性能

`node scripts/benchmark-mock-scale.mjs 1000 10000 6`：

- 100 批 / 100 请求 / 峰值并发 6；
- 总耗时 **6,491ms**，吞吐 **15.41 req/s**，覆盖 **1,000/1,000**；
- 平均模型耗时 254ms、p50 246ms、p95 354ms；排队/限流等待 0ms；堆增长 56.03MB。
- 对照：100 观众 / 1,000 消息：10 批 / 591ms / 16.92 req/s / 4.83MB。

### 27.3 入口删除

- `tests/unit/ai-ui.test.mjs`：AI 页面只调用 `/api/ai/analyze/*` 与报告；无 file input、textarea、`/api/ai/import`、`/api/ai/instructions`、`/api/ai/auto/*`；无 `methodSelect`；无 `alert()`。
- `routes.mjs` 断言：保留 analyze/report/result 路由；删除 auto/import/instructions/packages 写路由。
- `tests/integration/ai-api.test.mjs`：不再通过手动 HTTP 路由创建/导入；直接用 `createAnalysisJob`、`validateAnalysisImport`、`importAnalysisResult` 覆盖校验、版本、汇总、报告、结果下载与删除后失败。
- `v13-session-split` 改为直接模块调用；匿名 memory 请求现在返回 `AI_PROVIDER_CONFIG_REQUIRED`。
- `api.test` / `youtube-anonymous-session` 的包构建改为内部 `buildAnalysisPackage`。

### 27.4 全量结果

- `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`：
  **539 passed / 0 failed**（约 73 秒，2026-11-11）。
- 删除的旧测试：匿名/手动路径（`auto-analysis`、`auto-api`、`auto-compact`、`auto-client`、`auto-prompt`、`auto-assemble`、`manual-52-viewers`、`ai-import-repair`）。
- 未做：真实付费 API、真实浏览器、EXE 运行；见 §28。

## 28. v0.13.1 未验证

- 真实付费 API：本机无 Provider 配置/密钥/环境变量，**阻塞**。
- 真实浏览器 UI、暗色、390px、请求统计、暂停/取消、五步布局。
- EXE 运行（已构建 v0.13.1，UAC 拒绝）。
- 真实 Provider 429/Retry-After、1,000 观众、费用与延迟。

## 29. v0.13.1 七项实际使用修复

### 29.1 新增/更新测试

| 问题 | 测试 |
| --- | --- |
| 1 历史跳转选中 | `tests/unit/ai-selection.test.mjs`：请求 id 优先、未知/删除回退；`ai-ui` 断言 `query.session`、URL 恢复 |
| 2 配置状态 | `tests/unit/ai-config-state.test.mjs`：无配置/缺 Key/测试失败/未检测/缺价格；`v13-session-split` 断言 `hasCredential=true` 且响应不含 Key |
| 3 实时进度 | `tests/unit/ai-progress.test.mjs`：单场不确定、画像 65%、combined 60%、100% 仅 complete；`tests/integration/v13-progress.test.mjs`：运行中批次/观众数递增 |
| 4 无观众画像 | `v13-api-runner`：combined 保留单场报告、`memorySkipped`、memory-only 明确错误 |
| 5 报告重复 | `ai-ui`：`reportHost.append` 只有一处、`reportEpoch` 存在；无真实浏览器 |
| 6 Bilibili 主播名 | `monitoring-bilibili-detector`：`roomInfo` 失败回退 `masterInfo`；`bilibili-master-info`：请求路径与无 Cookie |
| 7 手动停止抑制 | `automatic-monitoring`：同周期多次 LIVE/错误不重启、重启保持、离线清除、新 liveTime 重启、`resume_capture`；`manual-stop-monitor`：HTTP 停止路径写入抑制 |

### 29.2 真实只读验证

- Bilibili 房间 `3`（解析 `23058`，未开播）：真实 `Master/info` 返回 `3号直播间` / `11153765`；`detect` 返回 `anchorName=3号直播间`，未伪造开播时间。
- Bilibili 房间 `5050` / `21144080`（直播中）：`roomInfo` 被平台风控拒绝（`PLATFORM`），`masterInfo` 回退成功返回真实主播名。
- 未做真实“手动停止→重启→仍直播”全流程；用 Mock + 可控时钟覆盖。

### 29.3 全量

- **548 passed / 0 failed**（约 73 秒）。
- 真实浏览器仍被本机策略阻止；EXE 已重建但未运行（UAC）；真实付费 API 无 Key，阻塞。

## 30. v0.13.1 第 8 项：API 配置编辑

### 30.1 单元

- `tests/unit/v13-providers.test.mjs`：
  - 只改 Model ID：同一 `id`、`isDefault`、`credentialReference`，旧 Key 保留。
  - `capabilities` 清零、`lastTestStatus=untested`、旧价格/contextLength/modelLabel 失效。
  - 空 `apiKey` 不覆盖；显式新 Key 替换。
  - 改名/并发不改变能力结果。
  - 新 store 实例（重启）读到新模型与 Key。
- `tests/unit/ai-settings-edit.test.mjs`：
  - 卡片有「编辑配置」，复用表单；`api.patch` 更新原 id。
  - 空 Key 不发送；有 keep/required/model-changed 文案。
  - PATCH 路由缺省 pricing 不清空；运行中配置保护；resume mismatch 映射。
  - 三语编辑文案齐全。

### 30.2 集成

- `tests/integration/v13-provider-edit.test.mjs`：
  - 模型-only PATCH：200，id/default/credential 不变，能力/价格失效，Key 仍在。
  - 空 Key PATCH 保留；新 Key 替换。
  - 改名/并发更新同一配置；其他 Provider 不受影响；非默认配置编辑不改变默认。
  - 区域切换无 Key → 400；有 Key → credential 轮换。
  - 空模型 → 400 且旧配置不变。
  - 运行中 PATCH/DELETE → 409 `AI_PROVIDER_CONFIG_IN_USE`。
  - 暂停后改模型，`resume` → 409 `AI_PROVIDER_CONFIG_CHANGED`。
  - AI 分析中心 `body.model` 使用新模型，报告正常保存。

### 30.3 未验收

- 真实浏览器点击「编辑配置→改 Model ID→保存」视觉流程（本机 headless 被策略阻止）。
- 真实百炼 Key 的编辑后真实生成；未伪造。
- EXE 已重建但 UAC 未运行。

## 31. AI 可靠性、Token 分批与自动流式（v0.13.1，2026-11-12）

### 31.1 单元

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/ai-attempts.test.mjs` | 已发出超时不重试；取消/暂停不重试；仅连接网络错误一次；429/5xx/4xx/无效响应/流中断策略；attempt 日志字段；注入时钟任务预算 |
| `tests/unit/ai-stream.test.mjs` | SSE `event/data` 与多行 data；跨任意 chunk 重组；空闲超时抛 `StreamIdleTimeoutError` 并调用 abort；OpenAI/Anthropic 累积 text/finish/usage |
| `tests/unit/ai-token-batching.test.mjs` | 预算默认/夹紧/小上下文自适应；输出预算；session 消息全覆盖；memory 观众不拆不丢、超预算单观众隔离、视图/摘录上限、批次上限显式失败；legacy 分配器兼容 |
| `tests/unit/ai-progress.test.mjs`（更新） | 多批 session 批次 + aggregate 单位；combined 单位；100% 仅 complete；跳过画像不计数 |
| `tests/unit/i18n.test.mjs` | 新增 request/saved/attempt/聚合/超时/用量未知三语文案键与占位符一致 |

### 31.2 集成（Mock Provider / 可控 SSE / 注入时钟，不消耗真实 API）

| 文件 | 覆盖 |
| --- | --- |
| `tests/integration/v14-session-batching.test.mjs` | 420 消息按 2k 预算多批；`ai_job_messages` 420 条唯一且每批 seq 合法；final aggregate 一次；报告 `mode=final`；单场无画像写入；批次 1 失败时在途批次 2 仍导入；失败不做 aggregate；resume 只发缺失批次、不重发已导入批次、最后只 aggregate 一次 |
| `tests/integration/v14-streaming-timeout.test.mjs` | 流式成功并导入；运行中首 token 进度；流提前结束 → `PROVIDER_STREAM_INTERRUPTED` 且 0 结果；超时 → `PROVIDER_TIMEOUT`、1 次尝试、usage unknown；取消 → `canceled`、1 次调用、0 结果；流式被拒绝 → 一次非流式回退、模式持久化；不完整 JSON → 一次 repair；Anthropic SSE 成功；任务预算 → `ANALYSIS_TASK_TIMEOUT`；429 三次尝试/retry=2/rateLimited=2；8 观众小预算 → 每观众恰一批、覆盖 8/8 |
| `tests/integration/v14-session-batching.test.mjs` | 失败后 `saved.sessionBatches` 反映已导入批次，状态仍为 `failed`（memory-only 语义），可恢复 |

### 31.3 真实浏览器（headless Edge + DevTools，合成 Fixture）

| 检查 | 结果 |
| --- | --- |
| AI 中心运行中 | ✅ 单场批次 4/70、等待汇总、请求运行中、已收到模型输出、尝试/成功/失败/取消/超时/重试、并发、token、费用、ETA（≥3 样本） |
| AI 中心完成 | ✅ 100%、70/70、final merge complete、保存报告/批次、无画像误报 |
| 暗色 | ✅ headless Edge 实测（AI 中心完成态）；暗色截图未单独保存到 `docs/screenshots/` |
| 390px | ✅ `docs/screenshots/ai-reliability-complete-v0131-narrow.png`，无横向溢出 |
| 设置页 | ✅ 无响应超时（180 秒）、单批输入上限（自动/2k–32k）字段与说明可见：`docs/screenshots/ai-reliability-settings-v0131-light.png` |
| 空提示框缺陷 | ✅ 修复全局 `[hidden]`，运行中截图不再出现空 beige callout |

> 上述浏览器页面由 `tests/.tmp/ui-v14-fixture.mjs`（开发用，未提交）启动，Provider 为 Mock SSE；不是真实付费 API 验收。

### 31.4 全量结果

- **583 passed / 0 failed**（2026-11-12，约 96–106 秒，`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`）。
- 新增 34 个测试（19 单元 + 11 集成 + 2 分批 + 2 进度）。
- 未做：真实付费 API、真实 174k token 大场、真实 EXE/UAC。

### 31.5 v0.13.2 构建与分批（2026-11-12）

- 全量：**597 passed / 0 failed**（约 93 秒）。
- `tests/unit/build-info.test.mjs`：开发读 `.git/HEAD`；打包 env 优先；`build-info.json` 回退；`buildSummary` 不泄露 appRoot。
- `tests/unit/ai-adapter-output.test.mjs`：DashScope 发送 `max_completion_tokens`，其他 Provider 不发送；`requestBytes`；`reasoning_tokens`/`reasoning_content` 只计数。
- `tests/unit/ai-repair-guard.test.mjs`：repair 保留原批 prompt，只截断上次回答；估算不超限。
- `tests/unit/ai-token-batching.test.mjs`：889 消息在 8/16/24/32k 下分别 24/11/6/4 批，覆盖 889/889；8k 不再 125 批；124 观众恰好一次；单观众 48k 硬上限显式失败。
- `tests/unit/bootstrap.test.mjs`：篡改缓存文件后 `app-root.stale` 并重新解压；marker 含 buildId。
- EXE：`buildId 89bf47ac620e`；asInvoker 副本实际启动，`/api/health`、`/api/bootstrap` 返回同一 build；第二次启动 `filesVerified=169`。
- 未做：真实付费 API、真实 UAC 双击、889 消息真实付费回放。

### 31.6 v0.13.2-r3 任务完成优先（2026-11-12）

- 全量：**603 passed / 0 failed**（约 96 秒）。
- `tests/integration/v14-task-budget.test.mjs`：
  - 21 分钟、61 分钟节点任务仍正常完成，无任务超时；
  - timeout 后进入 `needs_action`，保留已完成批次，resume 只补缺失批次/汇总；
  - 401 鉴权失败进入 `needs_action`，修复后可继续。
- `tests/integration/v14-pricing-optional.test.mjs`：空价格正常分析且无成本；完整价格计算成本；部分价格不计算总费用。
- `tests/unit/ai-token-batching.test.mjs`：2500 观众无总批次上限；889 消息分批不回退。
- `v14-session-batching`、`v13-scheduler`：批次失败/500 进入 `needs_action`，已完成兄弟批次保留，resume 不重发。
- 未做：真实长任务/真实付费 API；Mock/注入时钟已覆盖。

## 32. 长期画像校验、语言、分批次诊断与 usage 归属（v0.13.2，2026-11-13）

### 32.1 单元

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/ai-compact-memory.test.mjs` | 三语 Compact 示例本地化、无 `viewer_id`/无 `"locale":"en"`；旧 instructions.md 被当前运行时提示词替代；`memory` 四字段白名单；模型 `viewer_id`/`session_id`/`ref` 被丢弃；非法 operation 仍交给 Schema；重复/未知/缺失 ref 诊断；Compact Schema 不含 `viewer_id` |
| `tests/unit/ai-ui.test.mjs`（更新） | `AI_IMPORT_INVALID` 与 `unknown` 三语键；技术详情渲染 `error.errors`/`batchErrors`/`suggestedAction`；报告统计键；`partial` 文案明确「单场报告已完成」；无 innerHTML |
| `tests/unit/i18n.test.mjs` | 三语键仍完全一致（新增键已同步） |

### 32.2 集成（Mock Provider，隔离数据目录）

| 场景 | 文件/断言 |
| --- | --- |
| A 合法 Compact 一次导入 | `ai-memory-reliability`：1 次请求、1 条结果、2 个记忆头、`no_semantics` 已处理 |
| B 完整 ref 但证据缺失不能绕过校验 | 2 次请求（含一次 repair）、`AI_IMPORT_INVALID`、`MEMORY_EVIDENCE_REQUIRED`、0 结果/0 事实 |
| C 一次修复后合法保存 | repair 后 complete，事实 `stated`，memory usage `requests=2` |
| D 修复仍失败可恢复 | 状态 failed、`canResume=true`、`recoverable=true`、batchIndex 正确 |
| E 伪造 `viewer_id` | 事实仍归属 ref 映射的观众；结果 JSON 两个稳定 ID；伪造字段未落库 |
| F 跨观众 evidence | `MEMORY_EVIDENCE_OTHER_VIEWER`；0 事实/0 结果 |
| G 4 批并发仅 b02 失败 | 30/40 covered；`last_error_json.batches=[2]`；兄弟成功不清除；HTTP status 含 `error.errors`/`batchErrors` |
| H 重启 Resume 只补 b02 | 同目录重启后 `resume` 仅 1 次 b02 请求；complete 40/40 |
| I 重复提交幂等 | 同一批结果再次导入 `duplicate=true`，事实/结果数量不变 |
| J 日语画像 | 提示词含日语规则与日语示例、无 `"locale":"en"`；事实/`locale` 为日语 |
| K combined partial | 状态 `partial`、`sessionReportDone=true`、报告保留、统计 pending/failed 正确 |
| L usage 归属 | session 1 请求/100 输入、memory 1 请求/50 输入；任务总计 2/150/30；成本非零 |
| M 礼物-only 观众 | `zero_excerpt=true`，`no_semantics` 已处理，记忆头存在，0 语义事实 |

### 32.3 全量结果（本轮实测）

- 命令：`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`
- 结果：**628 passed / 0 failed**（2026-11-13，约 120 秒）。
- 新增 17 个测试（`ai-compact-memory` 7 + `ai-memory-reliability` 10），另更新 `ai-ui`。
- 未做：真实付费 API、真实浏览器截图（本机沙箱拒绝浏览器 Mojo 命名管道）、真实生产任务 Resume、EXE 构建/运行。
## 33. 真实 AI_IMPORT_INVALID 与观众级容错（v0.13.2，2026-11-13）

### 33.1 真实数据只读调查

- 复制 `E:\新建文件夹\database\livememory.db` 与批次 5 包到 `tests/.tmp`，只读查询。
- 任务 `aij_01M7963928KHJGNJTD64`：5 批/47 观众；批次 1–4 保存 40 名 semantic；批次 5 的 7 名 pending；usage 8 请求/77,204 input/37,327 output/cost null。
- 批次 5：`seq 3 → bilibili:1765635337`（ref 5）；`seq 5 → bilibili:5240206`（ref 3）。错误是把 seq 5 用于 ref 5。
- 生产日志：批次 5 初始 schema type/enum 错误 → 1 次 whole-batch repair → 修复后 `MEMORY_EVIDENCE_OTHER_VIEWER`；旧版无第二次修复。

### 33.2 新增/更新自动测试

| 场景 | 测试 |
| --- | --- |
| 原始跨观众证据 | `ai-memory-reliability` cross-viewer |
| 真实 ref/seq 冲突（ref5↔seq3、ref3↔seq5） | `ai-memory-reliability` ref/seq collision |
| 自动修复后成功 | `ai-memory-reliability` repair success / viewer-scoped repair success |
| 自动修复仍失败 | `ai-memory-reliability` complete ref coverage |
| 同批 9 合法/1 非法 | 四批并发 + concurrency=1 用例 |
| 合法观众独立保存、非法不写事实 | 上述用例的 facts/coverage 断言 |
| 后续批次继续（concurrency=1/4） | `ai-memory-reliability` 两个调度用例 |
| 重启 Resume 只处理失败观众 | 四批并发重启 + Resume 用例 |
| 重复 Resume 不重复事实 | duplicate 断言 |
| 事务中断回滚 | 既有 `ai-import` 数据库失败回滚测试 |
| 中文/日语 Prompt | `ai-compact-memory` + 日语画像用例 |
| 旧任务/旧报告兼容 | 全量既有 schema/旧结果测试 |
| Provider 超时/限流/取消 | 既有 `v14-task-budget`、`v14-streaming-timeout`、`v13-scheduler` |
| 单场成功 + 画像部分失败 | `ai-memory-reliability` session partial |
| Token/请求/费用 | `ai-memory-reliability` usage + 真实任务 usage 只读 |
| 易混淆证据编号 | ref/seq collision + Prompt ref 注解单元测试 |

### 33.3 真实任务副本回放（隔离，Mock Provider）

- 普通 Resume：1 次请求（仅批次 5 的 7 名 pending），complete 47/47。
- 模拟真实 ref/seq 错误：3 次请求（initial + whole repair + viewer repair），complete 47/47、41 semantic、0 failed，无跨观众写入。
- 不是真实 Provider 调用，不是生产 Resume。

### 33.4 全量结果

- `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`
- **632 passed / 0 failed**（2026-11-13，约 112 秒）。
- 未做：真实付费 API、真实生产 Resume、真实浏览器截图、UAC 双击。

## 34. 最终汇总截断与恢复（v0.13.2，2026-11-13）

### 34.1 真实故障只读证据

- 生产任务 `ses_01M77TM1Q80HQ4XSZTMV` / `aij_01M79KZEFWBCCJP8G1JK`：18/18 批保存、final 缺失；usage 20 请求、615,812 input / 136,220 output、cost null。
- 汇总请求 `maxTokens=8000`、`maxCompletionTokens=24000`、`estimatedInputTokens=34048`、`elapsedMs=199729`、HTTP 成功、`finish_reason=length`。
- `last_error_json.batches[0].batchIndex=0`；旧状态同样为 0。
- 只读复制数据库到 `tests/.tmp` 检查；生产数据未修改、未 Resume、未调用真实 Provider。

### 34.2 新增/更新自动测试

| 场景 | 测试 |
| --- | --- |
| 18 批全部成功、汇总截断 | `tests/integration/ai-aggregate-recovery.test.mjs` |
| 最终汇总失败后恢复只重试汇总 | 同上：继续时 0 次 batch、1 次 aggregate |
| 18 条结果 id/version/checksum 不变 | 同上：继续前后 `savedBatchRows` 深比较 |
| 汇总输出超预算返回可恢复错误 | 同上 + `ai-aggregate-budget` |
| HTTP 成功但 Schema/完整性失败统计 | 同上第二用例：`attemptStats.failed=0`、`outputStats.rejected>=1` |
| `batchIndex=0` 不影响恢复 | 同上：旧状态/旧 last_error 读取后 `error.batchIndex=null`、`failedBatches=[]` |
| 刷新浏览器后仍显示恢复 | 同上：重启后 `GET /api/ai/analyze/status` 返回 `recovery`；UI 静态断言 |
| 重启程序后仍可继续 | 同上：关闭/重启 server 后 HTTP `POST /resume` |
| 重复点击不创建重复任务 | 同上：第二次 Continue 0 次 Provider 请求、结果集不变 |
| 成功后按钮消失、报告展示 | 同上：`recovery=null`、`canResume=false`、final 存在 |
| 长期画像事实不重复写入 | 既有 `ai-memory-reliability` 幂等/Resume 用例 |
| 旧任务/旧数据库兼容 | 同上：旧 `batchIndex=0`、无 `outputRejected` 状态读取 |
| 中日英错误与恢复一致 | `tests/unit/ai-recovery-ui.test.mjs` + `i18n.test.mjs` |
| 汇总预算/schema/prompt | `tests/unit/ai-aggregate-budget.test.mjs` |
| 恢复动作分类 | `tests/unit/ai-recovery-state.test.mjs` |

### 34.3 全量结果（本轮实测）

- 命令：`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`
- 结果：**668 passed / 0 failed**（2026-11-13，约 130 秒）。
- 关键断言：18 批任务汇总截断后 `sessionBatchesCompleted=18`、`recovery.action=resume-aggregate`；重启后只发 1 次 aggregate、0 次 batch；18 条批次结果 checksum 不变；重复 Continue 0 次 Provider 请求。
- 未做：真实付费 Provider（本机无 Key）、真实生产任务 Resume、真实浏览器点击/截图、真实 UAC 双击。

### 34.4 隔离 EXE 验证（本轮实测）

- 正式 `dist/LiveMemory.exe` 重建：buildId `61da4c6991e1`、commit `205db74`、SHA-256 `7231c0560d79c0536d14dae7741609777a76ce575c52af284a73052c02b5475d`、91.8 MB、174 assets、RT_MANIFEST `requireAdministrator`。
- asInvoker 测试副本（仅测试设置 `LIVE_MEMORY_SKIP_ADMIN_CHECK=1`）使用独立数据目录实际启动：
  - `/api/health`：`buildId=61da4c6991e1`、`commit=205db74`，`mode=packaged`、`verified=true`。
  - `/api/bootstrap`：schema 14，AI 结果 Schema 1.3.0。
  - 打包后的 `/js/pages/ai.js` 含 `recoveryPanel`/`activateRecovery`/`resumeAggregate`；`/i18n/zh-CN.json` 的 `ai.center.recovery.resumeAggregate=继续最终汇总`。
  - 对生产 DB/runtime **只读副本**（18/18 真实失败任务）调用 `/api/ai/analyze/status`：`recovery.action=resume-aggregate`、`canResume=true`、`error.batchIndex=null`、`outputStats.responses=20/rejected=1`、`savedResults=18`、`analysisOutcome=incomplete`。
- 未在 EXE 中点击「继续」以避免真实付费 API 请求；真实 UAC 双击与真实浏览器点击仍未验收。

## 35. 分层汇总与真实 32 批恢复（v0.13.2，2026-11-13）

### 35.1 自动测试

| 场景 | 测试 |
| --- | --- |
| 1/8/18/32/64/128 批连续分组、无丢失/重复 | `tests/unit/ai-hierarchy.test.mjs` |
| 单组超预算自动拆分、最小单元保留 | 同上 |
| 三语局部 digest / final partial prompt | 同上 |
| 确定性 digest 覆盖/上限/证据 ref | 同上 |
| 缺失批次、伪造 seq 被拒绝 | 同上 |
| 32 批 final 有界、去重、时间排序 | 同上 |
| 32 批真实形状分层 + final 失败重启恢复 | `tests/integration/ai-hierarchy.test.mjs` |
| 单组截断只重试该组 | 同上 |
| 64/128 批请求数/深度上限 | 同上 |
| 截断一次有界重试后完成 | `tests/integration/ai-aggregate-recovery.test.mjs` |
| Provider 硬错误重启后只续 final | 同上 |
| 无效 final 计入 rejected 并确定性完成 | 同上 |

### 35.2 生产只读副本（本轮实测）

- 任务 `aij_01M7AD29G42TSN0DCFXA`：32/32 已保存，final 缺失，旧错误 `ANALYSIS_AGGREGATE_TOO_LARGE`（64,471 input / 48,000 limit）。
- 在新代码 + 本地 Mock Provider 下 Resume：2 个局部节点 + 1 次 final，**0 次 batch 重发**；完成；final 引用 32/32 批次。
- 节点 source hash/covered_batches/digest 持久化；任务 usage 包含 3 次汇总请求。

### 35.3 正式 EXE 实跑

- `dist/LiveMemory.exe`：buildId `68b663eec6fe` / commit `1070261` / SHA-256 `39562ce976ae925abdb86a6c97829a4aee21100c9fb38665f3493526dcd796bd` / 91.9 MB / 176 assets / `requireAdministrator`。
- asInvoker 测试副本 + 生产数据副本 + 本地 Mock Provider：
  - `/api/health` 返回同一 buildId；
  - 旧任务 `/api/ai/analyze/status` 返回 `recovery.action=resume-aggregate`、32/32、`canResume=true`；
  - `POST /api/ai/analyze/resume` 后 `complete`、`sessionAggregateDone=true`、`aggregate.mode=hierarchical`、`nodeTotal=2`、`attemptStats.failed=0`、`usage.requests` 包含汇总请求；
  - Mock 日志只有 2 次 digest + 1 次 final，**没有 batch 请求**；
  - 最终报告 8 个 topics、32 个 refs、覆盖 32/32 批次。
- 未做：真实付费 DeepSeek 请求、真实生产任务 Resume、真实 UAC 双击、真实浏览器点击。

### 35.4 全量结果

- **683 passed / 0 failed**（2026-11-13，约 163 秒，`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`）。

## 36. 长期画像输出预算、截断恢复与观众级断点（v0.13.2，2026-11-13）

### 36.1 自动测试

| 场景 | 测试 |
| --- | --- |
| 正常 JSON 输出 | 既有 `ai-memory-reliability` valid compact answer |
| `finish_reason=length` + 不完整 JSON | `ai-memory-output-recovery` split length |
| `finish_reason=length` + 空内容 | `ai-adapter-output` empty stream length；`ai-memory-output-recovery` single viewer budget bump |
| `finish_reason=stop` + JSON 格式错误 | `ai-memory-output-recovery` malformed JSON repair |
| 截断后自动缩小批次并成功 | `ai-memory-output-recovery` split length |
| 某观众消息异常多 → 独立处理 | `ai-memory-output-recovery` heavy viewer；`ai-token-batching` output isolation |
| 批次 2 失败、批次 1/3 已保存 | `ai-memory-output-recovery` non-contiguous resume |
| 153/975 之后继续 | 生产只读副本回放（§36.2）；自动化用 30/30 与 975/975 |
| 恢复不重复写事实 | non-contiguous resume + repeated Continue 0 请求 |
| 多次恢复/重启幂等 | 同上；既有 restart/Resume 用例 |
| 自动重试次数与 Token 统计 | `ai-adapter-output` usage on empty/length；`ai-memory-output-recovery` retried/budgetBumps |
| 975/975 覆盖 | `ai-memory-output-recovery` 975 viewers / 98 batches |
| 中文输出语言 | single viewer budget bump 事实 `喜欢吉他` |
| 迁移 schema 16 | `memory-migration` split 列；全部迁移断言更新 |

### 36.2 生产只读副本回放（Mock）

- 任务 `aij_01M7AJ05B5E2VRG9Z82G`：开始 17/100、153/975、822 pending。
- 只请求 b12、19–100；b12 首次空+length → 12.1/12.2；结束 100/100、975/975、facts 252、85 请求。
- 17 条旧结果 id/version 全部保留；重复继续 0 请求；关闭重开后再继续 complete。

### 36.3 全量结果

- **698 passed / 0 failed**（2026-11-13，约 188 秒，`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`）。

### 36.4 EXE

- `dist/LiveMemory.exe`：buildId `4b697b2cb227` / commit `ab32386` / SHA-256 `de9ddc18…` / 91.9 MB / 176 assets / `requireAdministrator`。
- asInvoker 测试副本 + 本地 Mock Provider（OpenAI-compatible SSE）+ 生产数据副本：
  - `/api/health` 返回同一 buildId/commit；`/api/status` schema 16；
  - 旧任务 `partial`、`17/100`、`153/975`、`resume-memory`、`canResume=true`、`lastFinishReason=null`；
  - `POST /api/ai/analyze/resume` 后 `complete`、`100/100`、`975/975`、85 次 Provider 请求、b12 自动拆 `12.1/12.2`、旧 17 条结果保留、facts 252。
- 未做：真实付费 DeepSeek、真实生产任务 Resume、真实 UAC 双击、真实浏览器点击。

## 37. RC0 P0-1：AI 定向补答回归（v0.13.2，2026-11-14）

### 37.1 复现与根因

- 修复前新增用例实际结果：首答返回观众 1、漏观众 2；补答只返回观众 2；旧代码用全量 refs 评估补答，`AI_IMPORT_INVALID / MEMORY_VIEWER_UPDATE_MISSING ref=1`，`covered=0`、`savedResults=0`、`usage.requests=2`。
- 根因：`evaluate(repaired.content)` 未传补答 prompt/onlyRefs；`mergeMemorySupplement()` 无调用者；补答失败直接丢首答；补答提示词缺 `viewer_excerpts.jsonl`。

### 37.2 回归矩阵（`tests/integration/ai-memory-supplement-regression.test.mjs`）

| # | 场景 | 关键断言 |
| --- | --- | --- |
| 1 | 正常完整回答 | 1 次请求、无补答、2/2、2 事实 |
| 2 | 首答漏 1 位观众 + 补答完整 | 2 请求（首答 + 补答）；补答 ref 只含缺失观众；2/2；2 条事实归属正确；重复 Continue 0 请求 |
| 3 | 补答仍缺（返回错误观众） | 首答合法观众保存；only missing `failed`；Resume 只请求它；旧结果保留；事实不重复 |
| 4 | 补答只覆盖部分缺失观众 | 首答 + 补答合法观众都保存；仍缺者 failed；Resume 后 3/3，事实不重复 |
| 5 | 补答含跨观众证据 | 该观众被拒；首答保留；`outputStats.rejected>=1`；重试后完成 |
| 6 | 补答返回重复事实 | 引擎去重；事实只 1 条；结果/版本不重复 |
| 7 | 补答非法 JSON | 首答保留；缺失观众 failed；Resume 完成 |
| 8 | 补答空响应 + `finish_reason=length` | 首答保留；不重发首答；只 2 次尝试（首答 + 1 次失败补答）；Resume 完成 |
| 9 | 中途退出/重启恢复 | 关闭重开只请求失败观众；旧 `ai_results` id/`result_json` 不变；旧事实不变；新观众追加版本 |
| 10 | 并发批次乱序完成 | 3 批并发、1 批补答非法；兄弟批次保存；Resume 只补 1 人；30/30；无重复事实 |
| 11 | 补答请求只含缺失内容 | 定向提示词只含缺失 ref 的契约/上下文/摘录/Schema；不重发其他观众正文 |
| 12 | 多次重复 Resume | 完成后再次 Resume 0 Provider 请求、结果/事实不变 |
| 13 | 动态拆分不受影响 | 既有 `ai-memory-output-recovery` split/budget bump/空响应用例全绿 |

### 37.3 全量结果（本轮实测）

- 命令：`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`
- 结果：**708 passed / 0 failed / 0 skipped**（2026-11-14，186,397 ms）。
- 基线 698；新增 10 个集成用例，全部通过。

### 37.4 EXE 与真实数据只读副本（本轮实测）

- 正式 EXE：buildId `e441070b57b5` / commit `81be9cd` / SHA-256 `27c0bfbe9227ed15693370c999df0fda7d3d39ffafbffc0b7b9c2ab2a9eb6e58` / 91.9 MB / 176 assets / `requireAdministrator`。
- asInvoker 测试副本 + 生产数据只读副本 + 本地 OpenAI-compatible Mock Provider；会话 `ses_01M7ACPCM8YB56VCV82S` 新建 memory job `aij_01M7BZPKAJ8WMYGZA8BS`（89 人 / 9 批）：
  - 首轮批次 2 首答漏 1 人、补答非法 JSON：`partial`、88/89、8/9 批、10 请求、1 failed；首答其余 9 人已保存。
  - 关闭重开：health 同 build；`partial`、`canResume=true`、88/89。
  - Resume：1 次请求、仅失败观众；`complete`、89/89、9/9、requests 10→11；批次 1/3–9 未重发。
  - 回放前 503 条 `ai_results` 全保留；事实 1,007→1,095→1,096；新 job 10 条结果（9 v1 + b2 v2）；89 条新事实；无重复事实；再次 Resume 0 请求。
- 这是正式 EXE + 真实数据只读副本 + Mock 的确定性回放，不是真实付费 Provider 验收，也不是生产任务 Resume。

### 37.5 未验证

- 真实付费 Provider 下补答质量、真实生产任务 Resume、真实 UAC 双击、真实浏览器点击。
- 未修改生产数据库；未做 schema/历史数据回填。

## 38. RC0 P0-4：YouTube 暂时性故障误判结束（v0.13.2，2026-11-14）

### 38.1 修复前复现

命令：`node --test --test-isolation=none tests/unit/youtube-lifecycle-regression.test.mjs`

结果：**7 failed / 1 passed**。失败场景与当时实际行为：

| # | 场景 | 修复前实际 | 期望 |
| --- | --- | --- | --- |
| 1 | 连续 10 次 HTTP 429 | 达到阈值后 `#finish('connection_failed')` | 保持 live/recoverable，继续退避 |
| 2 | 连续 12 次网络失败 | 阈值后结束场次 | 保持 live/recoverable |
| 3 | 500/502/503 | 结束场次 | 只退避重试 |
| 4 | HTTP 200 缺 `continuationContents` | 立即 `chat_ended` | invalid/transient |
| 5 | 6 种异常 200 结构 | 第一个异常即结束 | 全部 transient |
| 6 | stale token + refresh 失败 | 继续 poll 同一失效 token | 先 openChat 重取 |
| 7 | 单次观看页 `ended`/`video` | 立即结束 | 二次确认后才结束 |
| 8 | 用户主动停止 | 正常 | 正常（唯一通过） |

### 38.2 专项回归矩阵（修复后）

| # | 文件 | 场景 | 关键断言 |
| --- | --- | --- | --- |
| 1 | `tests/unit/youtube-lifecycle-regression.test.mjs` | 10 次 429 | 无 onEnd；`reconnecting/failed(retrying)`；Retry-After 生效；恢复后 connected |
| 2 | 同上 | 12 次网络失败 | 无 onEnd；failed 可恢复；同 adapter 恢复 |
| 3 | 同上 | 9 次 500/502/503 | 无 onEnd；恢复 |
| 4 | 同上 | 缺 continuationContents | parser `ended:false,invalid:true`；不结束 |
| 5 | 同上 | 6 种异常 200 | 不结束；invalid 可观测 |
| 6 | 同上 | stale + 2 次 refresh 失败 | poll 次数不增长；openChat 成功后恢复 |
| 7 | 同上 | 单次 ended/`video` | 不结束；第二次 live 读取消确认 |
| 8 | 同上 | 两次 ended | `platform_ended`；onEnd 一次；停止轮询 |
| 9 | 同上 | 聊天 ended 二次确认 | `chat_ended`；平台状态 unknown，不伪造 |
| 10 | 同上 | 第二次聊天读成功 | 不结束；恢复连接 |
| 11 | 同上 | 用户 stop | 无 onEnd；无后续 poll |
| 12 | `tests/integration/youtube-lifecycle.test.mjs` | 429/500/异常 200 + 恢复 | 同一 session、live、消息/观众不丢、事件去重、单 session |
| 13 | 同上 | 明确 ended | `platform_ended`、`platform_status=ended`、结束只一次、结束前后计数一致 |
| 14 | 同上 | 用户停止 | 立即 `user`；保留数据；platform_status 不变 |
| 15 | `tests/unit/youtube-anonymous-parser.test.mjs` | 200 缺 continuation | invalid，不再 ended |
| 16 | `tests/integration/youtube-anonymous-session.test.mjs` | 假直播结束 | 异常 200 + 观看页 ended → 正常结束 |
| 17 | `tests/integration/youtube-auto-monitoring.test.mjs` | 自动监听两场 | 第一场确认结束后回 waiting；第二场新 session |
| 18 | `tests/integration/live-api-multi.test.mjs` | 两场并发 | 既有并发/隔离/停止不回归 |

### 38.3 全量与跨平台回归

- 全量：**721 passed / 0 failed / 0 skipped**（2026-11-14，192,929 ms，`node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`）。
- Bilibili 专项：adapter/lifecycle/service/status/mapper/API + manual-stop + session-multi 共 **53 passed / 0 failed**。
- 新增测试数：10 unit + 2 integration；parser 更新 1 项。

### 38.4 断网/重连与结束/停止对照

| 场景 | 修复前 | 修复后 |
| --- | --- | --- |
| 429/5xx/断网 | 8 次后结束 session | `live` 保持；`reconnecting→failed`；继续 60s 上限退避 |
| HTTP 200 缺 continuation | `chat_ended` | `invalid`；退避/重试；可触发观看页探测 |
| continuation 失效 | 反复 poll 旧 token | `openChat` 重取；失败只退避 |
| 观看页单次 ended | 立即结束 | 二次确认；矛盾读取取消 |
| 聊天明确 ended/disabled | 依赖页面文本（未测试） | 观看页 or 第二次聊天页确认 |
| 平台确认结束 | 可重复/无保护 | 只结束一次，清 timer |
| 用户停止 | 立即 | 立即；不受二次确认延迟 |
| 重连后的 session | 理论上保留 | 集成测试证明同一 session、消息去重、观众保留 |

### 38.5 正式 EXE 与本地假 YouTube（本轮实测）

- 正式 EXE：buildId `59b7928cb78a` / commit `31886b2` / SHA-256 `e9fe5769…` / 96,419,840 bytes / 176 assets / `requireAdministrator`。
- asInvoker 测试副本 + `LIVE_MEMORY_TEST_YOUTUBE_WEB_BASE=http://127.0.0.1:<port>` + 本地假 YouTube：
  - `/api/health` buildId/commit 与 EXE 内一致；
  - 正常采集 3 条消息 / 2 位观众；
  - 关闭假服务 **180,513 ms**（3 分钟真实 TCP 断连）：session 仍 live，消息数 3，无第二场，无结束；
  - 重启假服务：同一 session 恢复到 4 条；stale continuation 重放 `msg-1` 后事件行 5 / 唯一 5；
  - 观看页 ended + 异常 200：`platform_ended`、`platform_status=ended`，结束前后计数一致，仅 1 条 session。
- 脚本：`scripts/verify-youtube-lifecycle-exe.mjs`。
- **不是**真实 YouTube 网络断网，**不是** UAC 双击，**不是**真实浏览器点击；真实平台 429/验证码/consent 仍未验证。

### 38.6 未验证

- 真实 YouTube 直播的拔网/切网 3 分钟、真实 429/验证码/consent、数小时长直播。
- 真实 UAC 双击、真实浏览器点击；未访问真实平台高频请求。
- 正式 EXE 的假服务地址只允许 loopback（`LIVE_MEMORY_TEST_YOUTUBE_WEB_BASE`），不是生产用户配置项。

## 39. RC0 P0-5：本地 API 鉴权与 asInvoker（v0.13.2，2026-11-14）

### 39.1 修复前复现

命令：`node tests/.tmp/p0-5-probe.mjs`（隔离数据目录；脚本随后删除）。修复前实测：

| 请求 | 结果 | 期望 |
| --- | --- | --- |
| `GET /api/bootstrap` | 200 | 401 |
| `GET /api/viewers` | 200 | 401 |
| `PATCH /api/settings` | 200（主题改成功） | 401 |
| `POST /api/simulate/start` | 201 | 401 |
| `POST /api/sessions/:id/stop` | 200（停止成功） | 401 |
| `POST /api/storage/location` | 400 `RELOCATION_INVALID`（已进入迁移处理） | 401 |
| `GET /api/events/stream` | 200 `text/event-stream` | 401 |
| `GET /api/viewers` + 伪造 Origin | 200 | 403 |
| `GET /api/viewers` + `Origin:null` | 200 | 403 |
| `GET /api/health` + 恶意 Host | 403 | 403（原本有效） |
| 无效 Cookie + `PATCH /api/settings` | 200 | 401 |

### 39.2 认证专项（新增）

| 文件 | 覆盖 |
| --- | --- |
| `tests/integration/api-auth.test.mjs`（14） | 无凭据读/写/危险操作/SSE 401；伪造 Origin/`Origin:null`/跨站元数据/恶意 Host 403；无效 Cookie/token；fragment-only URL；核心操作；危险操作仍校验；多页面/多 SSE；失效；重启；Provider Key/token 不泄漏 |
| `tests/integration/graceful-close.test.mjs`（1） | `server.close()` 删除 runtime 文件、停止 HTTP、重启数据库可用 |
| `tests/unit/server-auth.test.mjs`（6） | 一次性 token、Cookie 属性、过期、无效、`auth:false`、公开路径、Cookie 解析 |
| `tests/unit/auth-boot.test.mjs`（6） | fragment 读取/清除、交换、状态、boot 顺序、无 localStorage/console |
| `tests/unit/pe-manifest.test.mjs` | asInvoker 归一、构建脚本断言 |

### 39.3 结果

- 单元：**457 passed / 0 failed**。
- 集成：**288 passed / 0 failed**。
- 全量：**745 passed / 0 failed / 0 skipped（270,168 ms，2026-11-14）**。
- Bilibili 专项：**53 passed / 0 failed**。
- 认证专项：14 integration + 1 graceful + 6 auth service + 6 auth boot = **27**。

### 39.4 正式 EXE（本轮实测）

- `dist/LiveMemory.exe`：buildId `75588ba16aec` / commit `3d4232704dd9a710ee8c55a1688ec4ff9812821c` / SHA-256 `d3d1ddc1d1b207cd72bb6c6e03a3a07216885a3e2a53ca3bf9f1a5cb48a558ae` / `96,436,224` bytes / `177` assets / `asInvoker`。
- `scripts/verify-p0-5-exe.mjs`：**12/12**。Low Mandatory Level 直接启动（无 UAC）；未认证读/写/危险操作/SSE 401；伪造 Origin/null/恶意 Host 403；fragment→Cookie；核心操作+SSE 成功；一次性 token 重放 401；token 不在 runtime.json/日志；停止后监听关闭；重启旧 Cookie/token 401、新会话可用、数据保留。
- `scripts/verify-exe.mjs`：**10/10**（asInvoker、全新目录、重启、硬杀恢复、端口顺延、单实例、不可写目录、异目录、解压复用、CLI 三语）。
- `scripts/verify-youtube-lifecycle-exe.mjs`：**通过（180,934 ms 断连 → 同一 session 恢复 → 去重 5/5 → platform_ended）**。

### 39.5 未验证

- 真实浏览器自动打开/点击；真实 Ctrl+C/关闭命令行窗口的优雅退出。
- 真实桌面 UAC 不再适用（asInvoker）；本机 Low Mandatory Level 启动成功是普通权限证据。
- 同 Windows 用户恶意软件、共享/同步目录 ACL、真实平台长时运行、真实付费 Provider。
- 自动化 EXE 验证使用与浏览器相同的 HTTP 握手，不等于真实浏览器交互。

## 40. RC0-AI-EFFICIENCY：Token 归因、重复输入与动态分批（2026-11-14）

### 40.1 单元测试

`tests/unit/ai-token-efficiency.test.mjs`（12 项）：

1. OpenAI `prompt_tokens_details.cached_tokens` 解析为输入子集。
2. DeepSeek `prompt_cache_hit_tokens` 解析（`raw.source=deepseek-cache-fields`）。
3. Anthropic `cache_read` + `cache_creation` 归一到总输入（`input = 200 + 700 + 100`）。
4. 空 `usage` / 无 `usage` 返回 `null`，不返回 0。
5. 累计保留 input/output/reasoning/cached，`requests` 与 `attempts` 语义不同。
6. 缓存命中按配置的缓存单价计价（`cachePriced=true`）。
7. 未知价格返回 `null` 且不阻断（仍记录 token）。
8. 无 usage 的请求计一次 attempt、`unknownUsageAttempts+1`、token 不变。
9. attempt 记录 `usageSource`/`estimateSource`，未知字段为 `null`。
10. 画像提示词：非 structured 有 1 份文本 schema；structured 为 0 份但 `answerSchema` 仍在。
11. 画像提示词只出现 1 份输出示例（不再有 `## Output example (compact)`）。
12. 单场提示词同样只有 1 份 schema；structured 时 `estimatedTokens` 更小。
13. 稀疏观众：`viewerCapHard=20` 的批次数少于硬上限 10，且不丢/不重观众。
14. 密集观众：自适应不越过输出预算，仍按 10 人/批。

### 40.2 既有测试调整（语义不变）

| 文件 | 调整 |
| --- | --- |
| `tests/integration/v13-scheduler.test.mjs` | 批次数从 3 改为从 `batchTotal` 读回；保留"每次计划批次只请求一次""b01 不重复请求" |
| `tests/integration/v13-progress.test.mjs` | 进度断言改为"严格递增至完成" |
| `tests/integration/v13-memory-batches.test.mjs` | 未改（直接调用 `createViewerMemoryJob` 仍按 `viewersPerBatch` 硬上限） |
| `tests/integration/ai-memory-reliability.test.mjs` | 4 处：批次数量、语义/客观事实数、facts 数改为按 `batchTotal` 派生 |
| `tests/integration/ai-memory-supplement-regression.test.mjs` | 1 处：批次数量按 `batchTotal` 派生 |
| `tests/integration/ai-memory-output-recovery.test.mjs` | 2 处：90 位观众保证 ≥3 批；975 人任务按 `batchTotal` 断言 |
| `tests/unit/ai-compact-memory.test.mjs` | ref 表断言改为 `memory_context` 中的权威副本 |
| 3 个集成测试 + 测量脚本 | 改用 `parsePromptMemoryRefs()` 解析 `memory_context` |

### 40.3 测量（脚本，不进 CI）

```bat
node scripts/ai-efficiency-baseline.mjs --label after
node scripts/ai-efficiency-report.mjs --compare <before.json> <after.json>
```

14 场景；"优化前"来自 `git archive HEAD` 的未修改副本。

### 40.4 正式 EXE（本轮实测）

`scripts/verify-ai-token-exe.mjs`：见 `docs/STATUS.md` §0.26.7 的实际输出（16 项检查）。
另运行 `verify-p0-2-exe` / `verify-p0-5-exe` / `verify-exe` 确认备份、认证与 asInvoker 未回归。

### 40.5 未验证

- 真实付费 Provider 的 tokenizer 校准、缓存命中率、自适应分批的语义质量。
- 真实浏览器点击 UI 统计面板。

## 41. RC0 P0-3：Provider 兼容性、真实用量与付费验收（2026-11-14）

完整矩阵与结果：`docs/AI_PROVIDER_COMPATIBILITY.md`。阶段 A 未调用真实 API；阶段 B 在用户
授权后执行 DeepSeek `deepseek-flash`（$1.25 上限、仅合成数据），50 次真实请求、估算 $0.2553。

### 41.1 新增自动化

| 文件 | 用例 | 覆盖 |
| --- | --- | --- |
| `tests/unit/ai-provider-compat.test.mjs` | 13 | OpenAI 缓存写入字段、自报费用分离、缺失缓存价不当作 0、推理模型识别、OpenAI 参数形状（`max_completion_tokens`、无 temperature、`developer`）、其他家族 `max_tokens` 与 DeepSeek thinking 关闭、思考预留、能力测试 `json_schema`、推理探测预留、一次降级、泛化 “schema” 400 不降级、无关 400 仍失败 |
| `tests/integration/ai-provider-compat.test.mjs` | 3 | 真实 HTTP 路由首次能力测试即发 `json_schema` 并持久化；真实任务拒绝 Schema 后一次降级 + Schema 回填 + usage 归因 + 持久化降级；同一数据 10 与 20 上限的批次规划与 12/12 覆盖 |

### 41.2 全量

见 `docs/STATUS.md` §0.27：**797 passed / 0 failed / 0 skipped**（2026-11-14）。

### 41.3 10 vs 20：离线结构 + 真实语义

离线（Mock）：25 观众 3→2 请求，100 观众 10→6 请求，覆盖不变。

真实 DeepSeek（同一数据、温度 0、thinking 关闭，两次独立运行）：

| 运行 | 上限 | 覆盖 | 有效事实 | 请求 | 费用 |
| --- | --- | --- | --- | --- | --- |
| 1 | 10 | 25/25 | **67** | 7 | $0.02967 |
| 1 | 20 | 25/25 | **49** | 2 | $0.01130 |
| 2 | 10 | 25/25 | **74** | 6 | $0.02475 |
| 2 | 20 | 25/25 | **38** | 2 | $0.01057 |

20 人上限的事实保留率 73% / 51%，覆盖与结构校验仍通过。**判定为明显语义质量回归，
RC0 恢复默认 10 人/批**；20 只保留为技术上限与实验参数。

### 41.4 正式 EXE

见 `docs/STATUS.md` §0.27：buildId `69ec022cee31` / commit `f9b0cda` / SHA-256
`20d7a58b…`；Mock 矩阵 `verify-ai-token-exe` 16/16、`verify-exe` 10/10、
`verify-p0-5-exe` 12/12、`verify-p0-2-exe` 13/13；真实 DeepSeek EXE 验收 **11/11**
（40/40、79 事实、8 请求、$0.04422、备份、重启、Resume 0 请求）。

### 41.5 阶段 B 已覆盖

- 能力检测（首次真实失败：`length` 空内容 → thinking 关闭 → passed）。
- 单场报告（schema 1.3.0、4 批 + final）与长期画像（80/80）。
- 100 观众规模、暂停/重启 Resume、日语画像（60/60，语言正确）。
- 真实 usage（input/output/reasoning/cached）、费用估算、缓存命中。
- 0 重复 topic/statement、0 跨观众证据、0 无证据事实。

### 41.6 仍未验证

- 其他 Provider 的真实 `json_schema` 大 Schema、429/5xx/空响应/截断/`length`、真实缓存与费用。
- 真实官方账单核对；取消请求是否计费；thinking 开启时的质量/费用对照。
- cap10 仍会漏部分事实；长期画像质量只做到“未比 20 更差”的保守结论。
- 真实 EXE 的 Key 流程（若 §41.4 未完成）与真实浏览器截图。



## 42. RC0-USAGE-GUIDE：三语使用说明与封版（v0.13.2，2026-11-14）

### 42.1 范围与约束

本轮只新增控制台内「使用说明」入口、内容与样式，并完成 RC0 封版。测试重点不是 AI 语义，
而是**说明页的内容完整性、三语一致性、入口接线、响应式规则、只读性与既有功能回归**。

明确不新增、也不测试任何使用限制：观众数量、消息数量、直播时长、分析次数、Token、费用、
运行时间、批次数量；不新增强制审核或阻断确认。AI 分析、长期画像、事实合并、批次调度、
数据保存/恢复与 Provider 逻辑均未改动，数据库 schema 仍为 16。

### 42.2 新增自动化

`tests/unit/help-ui.test.mjs`（9 项，`node --test --test-isolation=none tests/unit/help-ui.test.mjs`）：

1. 导航、路由与图标接线（`index.html` / `app.js` / `base.css`）；三语 `nav.help` 非空。
2. 9 个章节按顺序渲染，带 `id`、`aria-labelledby`、`tabindex="-1"` 与对应 `h2`；目录 9 项。
3. 三语真实字典渲染：无未解析 `help.*` 键、无未替换占位符，章节标题/引导/步骤均出现。
4. 内容覆盖：Bilibili/YouTube 链接、直播历史、API Key、开始分析、明确说过、继续、RESTORE、FAQ。
5. 文案边界：明确“不限制观众数量…批次数量”“不会要求审核 AI 画像”“不会新增使用限制”。
6. 目录点击滚动并聚焦对应章节；三个操作按钮分别跳转 `/live`、`/settings`、`/ai`。
7. FAQ 渲染 8 组 `details/summary`，问答与字典逐一对应。
8. 只读：无 `innerHTML`/`alert`/`confirm`/`prompt`、无 `/api/*`、无 storage 访问；渲染结果无脚本。
9. 响应式 CSS：桌面 236px + 1fr、≤1000px 单列、≤700px 术语单列、`overflow-wrap:anywhere`、
   `scroll-margin-top` 避开粘性顶栏。

既有 `tests/unit/i18n.test.mjs` 同时保证三份字典键集完全一致、值非空、占位符一致。

### 42.3 全量回归

```text
node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
```

结果：**828 passed / 0 failed / 0 skipped（209,637 ms，2026-11-14）**。上一轮 819，本轮 +9。
未修改任何既有断言；金额、身份、去重、AI 批次/恢复、备份/恢复、认证测试保持原样并通过。

### 42.4 正式 EXE 验证

| 脚本 | 结果 | 覆盖 |
| --- | --- | --- |
| `scripts/verify-help-exe.mjs` | **14/14** | asInvoker；启动与 buildId；未认证 `/api/bootstrap` 401；认证后 schema 16；导航/路由/help 模块；导航图标；响应式 CSS；三语键一致；9 主题内容；无限制文案；切换日语生效 |
| `scripts/verify-exe.mjs` | **10/10** | asInvoker、全新目录、重启、硬杀恢复、端口顺延、单实例、不可写目录、异目录、解压复用、CLI 三语 |

EXE：`dist/LiveMemory.exe`，buildId `74ed76e88a51`，`96,733,184` bytes，SHA-256
`0f4cf0a39d1b7182182d681e6261f7517ab952142d0c4848d177e1788b6f2cdd`，`192` assets，
RT_MANIFEST `asInvoker`，构建时 HEAD `bc48a943af943cf8f7ae9abbbe1e3376669fb5ca`。

### 42.5 未验证 / 边界

- **真实浏览器截图、点击与窄屏设备**：本机 DSH 沙箱禁止 Chromium 的 mojo `platform_channel`
  （Chrome 154、Edge 157 均在启动时返回 0x5），无法在会话内启动浏览器。界面表现由真实字典的
  DOM 渲染测试、打包后 HTML/JS/CSS 的实际下发检查与响应式 CSS 断言覆盖；**不声称做过真实浏览器验收**。
  建议用户在本机打开 `#/help` 做一次明暗主题与窄屏目视确认。
- 未在干净 Windows 账户或另一台电脑上双击；未做屏幕阅读器实测。
- 未 Push / 未 Tag / 未发布；等待用户决定。
## 43. RC0-ADMIN-MANIFEST：恢复双击自动请求管理员权限（v0.13.2，2026-11-14）

### 43.1 范围

只恢复正式 EXE 的 `requireAdministrator` Manifest，并更新构建断言、测试脚本与文档。
不修改 Bootstrap 目录选择、数据目录解析、AI、直播采集、长期画像、Provider、备份恢复或任何业务逻辑；
不改数据库 schema（16）、结果 Schema（1.3.0）、提示词（v13.2）与备份格式。

### 43.2 构建与单测

- `scripts/build-windows.mjs`：`setManifestLevel(binary, 'requireAdministrator')`，注入前后断言；
  最终 EXE 再次读取，非 `requireAdministrator` 即构建失败。
- `tests/unit/pe-manifest.test.mjs`（2/2）：
  1. manifest 助手仍可生成 `asInvoker` 测试副本；
  2. 构建脚本断言 `requireAdministrator`，且不再包含 `setManifestLevel(binary, 'asInvoker')`。

### 43.3 自动化测试如何面对 UAC

自动化在非交互、非提升会话运行，无法点击 UAC；测试**不绕过 UAC**，而是：

1. 直接读取 `dist/LiveMemory.exe`，断言 Manifest 为 `requireAdministrator`；
2. 用新增的 `scripts/test-exe-copy.mjs` 生成测试专用 `asInvoker` 副本（只改内存副本，
   写入 `tests/.tmp/`，正式 EXE 不变）；
3. 在副本上运行原有功能场景。测试输出明确打印“functional checks use a test-only asInvoker copy”。

### 43.4 全量回归

```text
node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
```

结果：**828 passed / 0 failed / 0 skipped（212,358 ms，2026-11-14）**。测试数量不变（上一轮 828），
仅更新 Manifest 断言与测试启动方式；金额、身份、去重、AI、备份恢复、认证测试均未放宽。

### 43.5 正式 EXE 矩阵

| 脚本 | 结果 | 覆盖 |
| --- | --- | --- |
| `scripts/verify-exe.mjs` | **10/10** | 正式 Manifest `requireAdministrator` + 功能副本：全新目录、重启、硬杀恢复、端口顺延、单实例、不可写目录、异目录、解压复用、CLI 三语 |
| `scripts/verify-help-exe.mjs` | **14/14** | 正式 Manifest + 使用说明入口、未认证 401、schema 16、三语内容、响应式、切日语 |
| `scripts/verify-p0-5-exe.mjs` | **12/12** | 正式 Manifest + 未认证读写/SSE 401、伪造 Origin/null/恶意 Host 403、fragment→Cookie、一次性 token、重启失效、token 不泄漏 |
| `scripts/verify-p0-2-exe.mjs` | **13/13** | 正式 Manifest + 备份 → 全新目录恢复 → 重启 → 再次备份，凭据排除 |
| `scripts/verify-ai-token-exe.mjs` | **16/16** | 正式 Manifest + AI 画像分析、Token/缓存归因、失败批次、Resume、备份 |

EXE：`dist/LiveMemory.exe`，buildId `e438e74803cb`，`96,733,184` bytes，
SHA-256 `0cf672438a4723589f4164316e98965a6ff549a132deb30a243638a3f62531c8`，
`192` assets，RT_MANIFEST **`requireAdministrator`**，构建时 HEAD `cb286241fe5a4b3322455d661218bb0a14044983`。

### 43.6 未验证 / 用户验收

- **真实 UAC 双击、UAC 拒绝、提权后的真实桌面交互未自动化**：本会话无法与 UAC 对话框交互，
  也未在干净 Windows 账户/另一台电脑上验证。需要用户按 `docs/WINDOWS_RUNTIME.md` §13.5 人工验收。
- 未验证提权后 `profile-scan` 是否会命中另一个管理员账户的旧数据目录（逻辑未改，仍拒绝多库猜测）。
- 未 Push / 未 Tag / 未发布。
## 44. RC0 GitHub Release 发布前复核（v0.13.2，2026-11-15）

### 44.1 范围

本轮只准备发布材料，不改代码、不改版本号、不新增功能。没有新增自动化测试；复用上一轮的
828 项全量与 5 个正式 EXE 矩阵结果，并对发布包做独立的哈希、Manifest 与内容复核。
**未创建 tag、未 Push、未发布 Release、未上传资产。**

### 44.2 发布包

目录 `dist/release-v0.13.2-rc.0/`（gitignored）：

| 文件 | 字节 | SHA-256 |
| --- | --- | --- |
| `LiveMemory.exe` | 96,733,184 | `0cf672438a4723589f4164316e98965a6ff549a132deb30a243638a3f62531c8` |
| `README.md` | 48,321 | `3948d4c96c9eaf10e2d56590f65b527695e27559bd9dd110c69ec4887bcd427a` |
| `LICENSE` | 1,063 | `32f41a237cd7e80b1f83589c058ff8da73903dd25091b4eefb0114487182303b` |
| `RELEASE_NOTES.md` | 10,875 | `0a771d7fcbe25214e05f0c6f9ffeb9b0e2ad7bcc23d1149b827ce4edcfea2d7c` |
| `SHA256SUMS.txt` | 314 | `03eb1a791304251f18ebaa47d0c8120e7abc2bda3da1190a07049ba59da56c9f` |

压缩包 `dist/LiveMemory-v0.13.2-rc.0-windows-x64.zip`：35,724,481 bytes，
SHA-256 `8aa08f0e1e908e80880b578b8cf6d6eb24f560f968d338824ff5684bf5598a2f`。

### 44.3 复核结果

- [x] 压缩包只含 5 个文件，无嵌套目录；解压正常。
- [x] 解压后逐项对照 `SHA256SUMS.txt`：4/4 通过。
- [x] 解压后的 `LiveMemory.exe` 与 `dist/LiveMemory.exe` 哈希一致（96,733,184 bytes）。
- [x] 解压后的 EXE Manifest = `requireAdministrator`。
- [x] 包内无 API Key、Token、Cookie、数据库、聊天记录、`secrets/`、缓存、日志或调试文件。
- [x] Release Notes 与 README/STATUS 的功能描述一致；未声称所有 Provider 已验证、未声称 AI 结果完全准确。
- [x] 包内 EXE 的 buildId `e438e74803cb` 与 `build/build-info.json`、STATUS 记录一致。

### 44.4 未完成 / 待用户确认

- **真实 Windows 双击与 UAC 点击**：自动化不能代替，仍需用户在目标设备确认。
- **Push、创建 tag、创建 Release、上传资产**：等待用户明确授权；本轮未做任何一项。
- 未测试 SmartScreen/杀毒软件提示；EXE 未签名，Release Notes 已说明。
- 未在第二台电脑或干净 Windows 账户上安装验收。

### 44.5 结论

发布材料完整、哈希可复核、无敏感内容；**可以进入用户确认后的 GitHub Release 步骤**，
但不能把“材料就绪”描述为“已发布”。

## 45. PLATFORM-RESEARCH：TikTok / Twitch / 抖音只读验证（v0.13.2，2026-11-15）

### 45.1 范围与性质

本轮只做调查与公开直播间只读探测，**没有业务代码改动**，因此没有新增自动化测试、没有重跑
828 项全量测试（不适用）。下列结果是平台探测证据，不是 LiveMemory 产品的自动化测试。
未登录账号、未提供 Cookie、未购买/赠送礼物、未保存聊天正文；临时目录已删除。

### 45.2 Twitch

| 项目 | 结果 |
| --- | --- |
| 连接 | `wss://irc-ws.chat.twitch.tv:443`；`CAP REQ :twitch.tv/tags twitch.tv/commands`；匿名 `NICK justinfan98765` |
| 频道 | `xqc`、`shroud`、`sodapoppin`、`moonmoon`、`ludwig` |
| 45 秒样本 | **644 PRIVMSG**；`withUserId=644`、`withDisplayName=644`、`withMessageId=644`；ROOMSTATE 5；NOTICE 0 |
| 25 秒样本 | 239 条；非 ASCII 8；`emotes` 标签 9；0 重复消息 ID；Bits 0 |
| USERNOTICE | resub（Tier 1000/Prime、累计月数）、viewermilestone；较早样本出现 sub/subgift/submysterygift |
| 房间 ID | `@...room-id=71092938... :tmi.twitch.tv ROOMSTATE #xqc` |
| EventSub | `session_welcome` 成功；无 Token 订阅 `channel.chat.message` → HTTP 401 `OAuth token is missing` |

**结论：** 昵称、稳定 User ID、消息 ID、聊天原文在可观测窗口内可用；Bits 未观测；EventSub 需 OAuth；
匿名 IRC 未文档化，不能写成官方 API。

### 45.3 抖音

| 项目 | 结果 |
| --- | --- |
| 对象 | `live.douyin.com/708764876300`（东方甄选官方旗舰店） |
| 连接 | dyhub 0.3.1 lightweight（临时目录）；`status=live`；`frameCount=42`；约 7 秒 175 条消息 |
| 45 秒事件 | 16 chat / 192 member / 25 like / 3 follow / 8 room / **0 gift** |
| 30 秒 chat | 13 条；13/13 有 `user.id`、昵称、`secUid`、消息 ID；13/13 含 CJK；0 重复 |
| 房间状态 | 直播 `status=2`；已结束 `status=4`；公开页无需登录 |
| 礼物 | 匿名 0；README/源码说明 2026 年起礼物只推登录会话；未提供 Cookie，未验证 |

**结论：** 匿名弹幕/昵称/稳定 UID 可用；礼物必须登录 Cookie；本地签名脚本 AGPL；逆向协议有风险。

### 45.4 TikTok

| 项目 | 结果 |
| --- | --- |
| 库 | `tiktok-live-connector` 2.5.0 / 2.4.4 / 1.2.3（临时目录，hoisted） |
| 2.5.0 / 2.4.4 | `SignatureMissingTokensError`；`fetchWebcastSignatureFromEulerRoute` 返回 “This endpoint requires a Business plan” |
| 1.2.3 | 本地签名请求 5 秒超时；无事件 |
| 页面 | `tiktok.com/@.../live` 返回 WAF “Please wait...” 挑战页；未绕过 |
| 真实事件 | **0**（没有连接成功） |

**结论：** 当前免费/无第三方路径不可用；AGPL + 约 60 依赖 + 付费签名；只能标“尚未验证/暂缓”。

### 45.5 证据边界

- 上述数字只代表 2026-11-15 的时间窗口与公开房间，不代表平台保证；不能据此承诺“零漏消息”。
- 未验证：Twitch Bits/EventSub OAuth/DCF/真实断网/下播；抖音礼物/连送/重连/多房间/千条每秒；
  TikTok 全部真实事件；三平台 Node SEA。
- 临时验证目录（TTLC 安装、dyhub 构建、探测脚本）已删除；未写 `%LOCALAPPDATA%\LiveMemory`。

### 45.6 结论

Twitch 具备进入正式开发的条件；抖音需要先决策登录 Cookie 与 AGPL；TikTok 暂缓。
完整报告与引用见 `docs/archive/PLATFORM_RESEARCH_TIKTOK_TWITCH_DOUYIN.md`。

## 46. TWITCH-M1：Twitch 正式接入、真实直播与 Windows EXE（v0.13.2，2026-11-15）

### 46.1 范围与性质

本轮在 `feature/twitch` 实现 Twitch 匿名 IRC 公开聊天 + 只读公开频道元数据，接入统一
`EventIngest`/`SessionManager`/`MonitoringManager`/SQLite/AI 读模型；构建正式 Windows EXE 并用真实
公开频道运行验证。**未改数据库 schema（16）、结果 Schema 1.3.0、提示词 v13.2、默认 10 人/批、
Bilibili/YouTube 适配器、AI Provider/调度/提示词规则；未新增运行时依赖。**

### 46.2 新增自动化测试（47 项）

| 文件 | 数量 | 覆盖 |
| --- | --- | --- |
| `tests/unit/twitch-link.test.mjs` | 5 | 裸账号、twitch.tv/www/m/go、player/popout、视频/剪辑/目录/外站拒绝、`extractTwitchLogin` |
| `tests/unit/twitch-irc.test.mjs` | 8 | 标签转义、转义往返、带前缀 PRIVMSG、多行帧、emotes 范围、badges/月数、`/me` ACTION |
| `tests/unit/twitch-mapper.test.mjs` | 10 | 稳定 ID/昵称/消息 ID/时间/Unicode/emotes、缺失 ID、Bits、sub/resub、Prime/未知 Tier、subgift、submysterygift 跳过、viewermilestone 跳过、ROOMSTATE |
| `tests/unit/twitch-adapter.test.mjs` | 6 | 匿名 JOIN/CAP、PING/PONG、重复消息 ID、订阅通知、断线同 session 重连、两次离线确认、错误不结束、频道暂停拒绝 |
| `tests/unit/twitch-service.test.mjs` | 6 | checkChannel 直播/离线、connect 稳定 channel id、离线拒绝、重复房间、能力边界 |
| `tests/unit/monitoring-twitch-detector.test.mjs` | 4 | resolve 身份、live/offline 观察、`stream.id` 周期键、监控错误分类 |
| `tests/integration/twitch-session.test.mjs` | 2 | 真实 SQLite + SessionManager + TwitchService：聊天/订阅/Bits 入库、去重、观众身份、AI 包、停止；两频道隔离 |
| `tests/integration/twitch-monitoring.test.mjs` | 1 | 真实监控器 + detector + service + SQLite：离线目标 → 开播 → 自动创建 session → 真实事件 → 停止后目标保留 |
| `tests/unit/twitch-ui.test.mjs` | 5 | Twitch Tab/API 接线、未知金额不显示 0.00、三语键一致、历史筛选、HTTP 路由与构建必需模块 |

关键断言：

- 同一 `id` 重复投递只入库一次；跨频道事件不串场；`viewer_id = twitch:<user-id>`。
- Bits/订阅/赠订 `amount_minor=null`、`currency=null`、`value_kind=unknown`；Bits 数量写入 `gift_quantity`，
  `amount_display` 保留 `N Bits`；赠订接收者不是付款者。
- 网络错误/429/状态读取失败不结束；两次有效离线或 stream id 变化才结束。
- 三语 `common.platform.twitch`、`live.source.twitch*`、`errors.twitch*`、`monitoring.add.twitch*` 键集一致。
- 构建脚本包含 Twitch adapter/client/irc/link/mapper/service 与监控 detector；缺少任一模块构建失败。

### 46.3 真实 Twitch 只读验证

未登录、未付费、未保存或展示聊天正文；临时数据目录为 `tests/.tmp`：

| 验证 | 结果 |
| --- | --- |
| `xqc` 45 秒（源码服务） | 138 条事件；138/138 有 `user-id` + 消息 `id`；108 个唯一身份；7 条 `emotes`；7 条非 ASCII |
| 6 频道并发 60 秒（`xqc`/`shroud`/`sodapoppin`/`moonmoon`/`ludwig`/`summit1g`） | 418 条事件；418/418 有 User ID + 消息 ID；304 个唯一身份；40 条 `emotes`；10 条非 ASCII；1 条真实 resub（Prime）；0 Bits、0 赠订 |
| 正式 EXE + `xqc` | 连接/入库成功；4 条聊天；4/4 有 `twitch:<id>` 与消息 ID；停止后数据保留；重启后仍在 |
| 正式 EXE + 自动监听 | 添加目标 → `check` → `state=recording` → 3 条真实聊天 → 停止 → 删除目标 |

### 46.4 全量回归

```bat
node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
```

- **875 passed / 0 failed / 0 skipped（253,002 ms，2026-11-15）**；上一轮 828，本轮 +47。
- Bilibili/YouTube 既有测试全部通过；真实 Bilibili 房间 `6`（真实 `7734200`）20 秒：
  7 条聊天 / 7 个可识别观众 / 0 付费 / `ended`。
- 真实 Bilibili 房间 `5050` 当时未开播，`BILIBILI_ROOM_OFFLINE` 是正确行为，不作为失败。

### 46.5 正式 EXE 矩阵

正式 EXE：`D:\LiveMemory\dist\LiveMemory.exe`，buildId `a4bf602de264`，SHA-256
`6a90f564b0fd31adabd67b68a764bfe1800d402fd35fcabe3b601ec9d15e6d2d`，96,828,416 bytes，
commit `7da0e0d`，Manifest `requireAdministrator`。功能场景使用同一二进制的 asInvoker 测试副本。

| 脚本 | 结果 |
| --- | --- |
| `scripts/verify-twitch-exe.mjs` | **20/20**（Manifest、启动/buildId、Twitch status、真实频道、连接、聊天、稳定 ID、停止、自动监听目标/check/session/入库/删除、SQLite ID、重启、会话持久化、AI 报告 200、观众读模型 200、Bilibili/YouTube 状态 200、Twitch 保留策略） |
| `scripts/verify-exe.mjs` | **10/10** |
| `scripts/verify-p0-5-exe.mjs` | **12/12** |
| `scripts/verify-p0-2-exe.mjs` | **13/13** |
| `scripts/verify-help-exe.mjs` | **14/14** |
| `scripts/verify-ai-token-exe.mjs` | **16/16** |
| `scripts/verify-youtube-lifecycle-exe.mjs` | **PASS**（180,524 ms 断网 → 同 session 恢复 → 去重 → `platform_ended`） |

### 46.6 未验证 / 不得宣称

- **Bits 真实事件、赠订真实事件**：仅解析与 Mock 测试；真实公开频道样本中未观测到。
- **EventSub OAuth**：未实现；需要 User Token、应用 Client ID 与 scope，本构建不要求普通主播注册应用。
- **真实拔网/真实“直播中→下播”**：协议与状态机由自动化覆盖，真实网络演练未完成。
- **真实 UAC 双击/点击**：自动化不能点击 UAC；只断言 Manifest 与同一二进制功能副本。
- **长时间 10+ 频道、千条/秒、限流叠加**：未验证。
- 不得把匿名 IRC / 公开 GQL 描述为 Twitch 官方稳定 API；不得把 Bits/Tier/月数换算成收入。

## 47. DOUYIN-LOGIN-FIX：浏览器扫码、Cookie 验证与礼物分级（v0.13.2，2026-11-15）

### 47.1 新增 / 更新测试

| 文件 | 数量 | 关键断言 |
| --- | --- | --- |
| `tests/unit/douyin-browser-login.test.mjs` | 10 | 启动参数不含 headless/no-sandbox/stealth；只接受已知 Chrome/Edge；`DevToolsActivePort` 解析；只保留 `douyin.com` Cookie；二维码只接受官方域名；Fake CDP 捕获二维码并验证；无浏览器/未标记资料目录/取消/清理 |
| `tests/unit/douyin-login.test.mjs` | 14 | 格式/不完整/过期分类；只有平台确认才保存为登录；假会话/4031/网络/不确定状态；`sid_guard`；状态不返回 Cookie；加密存储验证标记 |
| `tests/integration/douyin-login-service.test.mjs` | 3 | Service 层登录状态、`saved_unverified` 能力、退出后回到匿名 |
| `tests/integration/douyin-session.test.mjs` | 4（+1） | 原有采集/多房间/礼物；新增「扫码/会话/连接/礼物」四级状态与断开后仍保留观测 |
| `tests/unit/douyin-ui.test.mjs` / `i18n.test.mjs` | 8 + 4 | 三语键集/占位符；浏览器登录端点；12 步 Cookie 教程；无 `innerHTML`；构建必需模块 |
| `tests/integration/api-auth.test.mjs` | 14 | 新增 6 个抖音登录路由未认证 401 |

### 47.2 全量

```bat
node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"
```

- **944 passed / 0 failed / 0 skipped（298,824 ms，2026-11-15 最终复跑）**；上一轮 923，本轮 +21。
- `tests/integration/api-auth.test.mjs` 单独复跑 **14/14**。

### 47.3 真实浏览器扫码验证（未扫码）

`node scripts/verify-douyin-browser-login.mjs`（真实 Chrome，专用资料目录）：

| 检查 | 结果 |
| --- | --- |
| 检测 Chrome/Edge | PASS（Chrome 157） |
| 打开流程/状态不声称登录 | PASS（`waiting`） |
| 捕获官方二维码 | PASS（PNG base64，`is_frontier=true`，约 54 秒） |
| 状态不含 Cookie/二维码 token | PASS |
| 取消并移除二维码 | PASS |
| 专用资料目录可删除 | PASS |
| 无浏览器回退 | PASS（`unavailable`） |
| **合计** | **8/8**；**未扫码** |

### 47.4 正式 EXE

正式 EXE：`D:\LiveMemory\dist\LiveMemory.exe`，buildId `a0bc7f9136df`，commit `6f7f0d6`，
SHA-256 `48cc12274c6c4e0b3d5e7a10e1c6766db8fb8f49f74c8a8f8ad7e2ae025aa699`，`97,584,640` B，
Manifest `requireAdministrator`。功能场景使用同一二进制 asInvoker 测试副本。

| 脚本 | 结果 |
| --- | --- |
| `scripts/verify-douyin-exe.mjs` | **25/27**；2 项浏览器启动在 DSH 作业对象内被阻止（Chrome 直接子进程 `0x80000003`、PowerShell 回退无端口），其余登录状态/Cookie 负向/教程资源/匿名采集/重启/AI 通过 |
| `scripts/verify-exe.mjs` | **10/10** |
| `scripts/verify-twitch-exe.mjs` | **20/20** |
| Bilibili / YouTube / Twitch 状态 | 均 200 |

### 47.5 未验证 / 不得宣称

- **真实手机扫码成功、扫码成功率**：本轮 0 次扫码（无账号），不能给成功率。
- **真实 Cookie 正向验证**：需要账号；本轮只验证格式/不完整/假会话负向。
- **登录后礼物推送、真实礼物/连送/付费留言**：匿名 0 条，标为未观测。
- **EXE 浏览器启动**：沙箱内失败；同一模块在普通 Node 顶层真实 Chrome 8/8，需人工在普通桌面验收。
- 干净 Windows 电脑、无 Chrome/Edge 环境、非管理员账户、真实 UAC 点击。

## 48. DOUYIN-SINGLE-WINDOW：重复浏览器窗口修复（v0.13.2，2026-11-15）

### 48.1 根因与复现

- **真实 EXE 日志（单次点击）**：`directExit=0`、`portFile=false`，随后 `kind:powershell` 启动成功。
  直接 `spawn` 的 Chrome 未写 DevTools 端口却可能已开窗，PowerShell 回退再开一个 → 两个窗口。
- **并发**：`start()` 修复前仅用 `state && this.running` 防重入，而 `running` 在 CDP 握手后才赋值；
  `opening` 期间并发 `start()` 会各自 `#launchBrowser()`。真实复现 `Promise.all([start(), start()])`。
- **孤儿/复用**：直接 spawn 未写 `browser.pid`；失败/取消时无法 taskkill，下次无法复用。
- **排除**：干净/复用 Profile 下 `--new-window`、仅 URL、仅 new-window 都是 1 窗口；未同时启动 Chrome/Edge。
- **修复**：Windows 只走一次 PowerShell；启动前清理专用 Profile 孤儿；同步并发锁；PID 复用；移除 `--new-window`。

### 48.2 新增测试

| 文件 | 数量 | 断言 |
| --- | --- | --- |
| `tests/unit/douyin-browser-login.test.mjs` | +3 | 并发 start 只 1 次 launch；活动窗口只 focus；取消后重新 start 只 1 次 |
| `scripts/verify-douyin-browser-login.mjs` | 12 项真实 Chrome | 单次 1 窗口；再次点击 0 launch/1 窗口；并发双击 1 launch/1 窗口；已有窗口 reuse 同 port/1 窗口；取消/清理 |

### 48.3 真实 Chrome 窗口计数（非模拟）

| 场景 | 结果 |
| --- | --- |
| 单次点击 | 1 target / 1 window |
| 已打开时再次点击 | 0 次新 launch、1 window、focus +1 |
| 快速双击 | 1 次 launch、1 target / 1 window |
| 第二个 LiveMemory 侧流程 | `kind=reuse`、同 port、1 window |
| 取消/清理 | 窗口关闭、Profile 可删除 |
| **合计** | **12/12** |

### 48.4 全量与 EXE

- 全量：**947 passed / 0 failed / 0 skipped（292,737 ms，2026-11-15）**；上一轮 944，本轮 +3。
- `verify-exe`：**10/10**。
- `verify-douyin-exe`：**25/27**；2 项仍是 EXE 内浏览器启动被 DSH 作业对象阻止，与本轮修复无关。
- 新 EXE：`d37c8f262dc4` / commit `75c574c` / SHA-256 `c3b1fa8b…` / `97,591,296` B / requireAdministrator。

### 48.5 未验证 / 不得宣称

- **EXE 内实际窗口数量**：沙箱无法自动验证；需普通 Windows 桌面双击 EXE 人工确认。
- 真实手机扫码复验；真实礼物仍为未观测。
- 不要用模拟 DOM/假 CDP 结果冒充真实窗口计数；本轮计数来自真实 Chrome + `Browser.getWindowForTarget`。


## 49. TIKTOK-M1：TikTok LIVE 接入（2026-11-15）

### 49.1 新增自动化测试（56 项）

| 文件 | 数量 | 覆盖 |
| --- | --- | --- |
| `tests/unit/tiktok-link.test.mjs` | 4 | URL/@handle/裸 handle；拒绝视频、短链、搜索、其它站点 |
| `tests/unit/tiktok-messages.test.mjs` | 12 | protobuf 编解码/截断/未知字段；chat/gift/member/like/social/roomseq/control；Unicode/Emoji；钻石展示值；无 msgId 指纹去重；WS 封装 |
| `tests/unit/tiktok-client.test.mjs` | 8 | api-live 参数（sourceType=54）；用户不存在；403/429；网络失败；room info；礼物目录缓存；room info 失败不翻转 live；status=4 |
| `tests/unit/tiktok-signer.test.mjs` | 8 | connect URL/无 Key；cursor；可选 API Key；429；402/403 付费阻断；空响应/缺 cursor；非法 roomId；自定义 baseUrl |
| `tests/unit/tiktok-adapter.test.mjs` | 8 | 连接/聊天/重复 msgId；连送最终态；超时冲刷；断线→重连；两次离线确认；控制消息单次；member/like/viewers；stop 后迟到批次 |
| `tests/unit/tiktok-ui.test.mjs` | 8 | TikTok Tab/API 路由；能力声明；三语键一致；构建必需模块；浏览器启动参数；gzip 帧解码；浏览器路径校验；传输设置 |
| `tests/integration/tiktok-session.test.mjs` | 3 | 真实 SessionManager/EventIngest/SQLite；稳定 ID；礼物展示值；AI 包；重复房间；多房间独立 |
| `tests/integration/tiktok-monitoring.test.mjs` | 4 | 自动开播 → recording；离线不建 session；不存在 → MONITOR_NOT_FOUND；监控策略含 tiktok |
| `tests/integration/api-auth.test.mjs` | +6 断言 | 6 个 TikTok 路由未认证 401 |

### 49.2 全量

- `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`
- **1003 passed / 0 failed / 0 skipped（326,436.09 ms，2026-11-15）**；上一轮 947，本轮 +56。

### 49.3 真实平台验证

| 脚本 | 结果 |
| --- | --- |
| `scripts/verify-tiktok-exe.mjs`（真实 TikTok + 自动监听 + 重启 + AI + 四平台状态） | **20/20** |
| `scripts/verify-exe.mjs`（启动/重启/硬杀/端口/单实例/不可写目录/CLI） | **10/10** |

真实数据：源码服务器 6 条 chat（6/6 `tiktok:<id>`、5 个身份）；正式 EXE 6 条（3 个身份），
SQLite 6/6 external_id；自动监听目标 check → recording → 真实 chat → 删除。

### 49.4 未验证 / 不得宣称

- 真实礼物、连送、订阅事件（本次直播无送礼）；礼物语义只到“解析 + 自动化测试”。
- 浏览器中继登录后的聊天投递（无 TikTok 账号）；匿名 `room/enter 403` 已实测。
- 真实断网、真实“直播中→下播”长跑、多房间并发（免费签名通道 5 次/分钟突发限制）。
- 真实 Windows UAC 双击；干净 Windows 账户。

## 50. TIKTOK-M2：连接稳定性、浏览器登录与真实长测（2026-11-15）

### 50.1 新增/扩充自动化（25 项）

| 文件 | 数量 | 覆盖 |
| --- | --- | --- |
| `tests/unit/tiktok-rate-budget.test.mjs` | 5 | 解析 `ratelimit-*`/`Retry-After`；按窗口分摊；429 完整等待；窗口滚动；两个房间共享预算 |
| `tests/unit/tiktok-reconnect.test.mjs` | 6 | 429 进入 `rate_limited` 且不提前重试；0 消息批次算成功；协议错误重置 cursor；断线恢复记录 gap；房间 ID 变化结束同一场；付费拒绝为 user-action |
| `tests/unit/tiktok-browser-login.test.mjs` | 8 | Cookie+页面→已登录；无/过期 Cookie；验证与事件接收分离；cookie+403→平台拒绝；并发 start 只启一次；cancel；持久化；无 dataDir |
| `tests/unit/tiktok-signer.test.mjs` | +5 | 匿名 30/h 节奏；完整 Retry-After；403 rate-limit 不误报付费；200 JSON rate-limit；共享预算本地拒绝 |
| `tests/integration/tiktok-session.test.mjs` | +1（共 4） | 状态暴露 capture/rateLimit/login；浏览器中继必须先 `logged_in` 才建 session |
| `tests/unit/tiktok-ui.test.mjs` | 更新 | 登录 5 路由、登录/采集状态键、三语一致、构建模块（rate-budget/browser-launch/browser-login） |
| `tests/integration/api-auth.test.mjs` | +5 断言 | 5 个 TikTok 登录路由未认证 401 |
| `tests/integration/monitoring-api.test.mjs` | 时序稳健性 | 重启恢复允许短暂 `checking`，等待稳定 `waiting`；不改变产品逻辑 |

### 50.2 全量

- `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"`
- 首跑：**1027 passed / 1 failed / 0 skipped（478,698.94 ms）**；唯一失败是 `monitoring-api` 重启瞬间断言 `waiting` 实际为 `checking` 的时序问题，与 TikTok 无关。
- 修正测试等待稳定状态后重跑：**1028 passed / 0 failed / 0 skipped（508,176.15 ms，2026-11-15）**。
- 新增 25 项；上一轮 1003。

### 50.3 真实平台

| 脚本/窗口 | 结果 |
| --- | --- |
| `scripts/verify-tiktok-live-30m.mjs aljazeeraenglish 3` | 24 chat / 11 viewers / 24 msgId / 24 UID / 0 重连 / 0 限流 / 2 请求 |
| `scripts/verify-tiktok-live-30m.mjs aljazeeraenglish 30` | **146 chat / 49 viewers / 146 msgId / 146 UID / 63 非 ASCII / 0 重连 / 0 限流 / 14 请求 / 30.01 分钟** |
| `scripts/verify-bilibili.mjs 6 15` | 4 chat / 3 可识别观众 / 停止 `ended` |
| `scripts/verify-youtube-anonymous.mjs 4t4AQ15yj1M 15` | 51 chat / 51 channel id / 1 gift / 10 活跃观众 / 停止 `ended` |
| `scripts/verify-tiktok-browser-login.mjs` | **BLOCKED**：DSH 沙箱无法从 Node 启动 Chromium；不伪造 PASS |
| `scripts/verify-tiktok-exe.mjs` | **21/21** |
| `scripts/verify-exe.mjs` | **10/10** |
| `scripts/verify-twitch-exe.mjs kato_junichi0817` | **20/20**（25 chat / 25 `twitch:<id>`） |
| `scripts/verify-douyin-exe.mjs` | **25/27 + 1 NOT-OBSERVED**（3 chat / 3 `douyin:<id>`；2 项浏览器启动受沙箱限制） |

### 50.4 未验证 / 不得宣称

- 真实浏览器扫码/登录/登录后弹幕：BLOCKED，待普通 Windows 桌面人工验收。
- 真实礼物/连送/订阅：未观测。
- 真实网络中断、真实“直播中→下播”长跑、多房间真实并发：未执行；自动化覆盖状态机。
- 真实 UAC 双击、干净 Windows 账户：未验证。

## 51. TIKTOK-M4：真实 403、PushFrame 与状态一致性（2026-11-16）

### 51.1 新增/更新的自动化

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/tiktok-ui.test.mjs` | 真实 `PushFrame`（gzip/未压缩/控制帧）→ `decodeFramePayload`；`waitForReady` 在 403 后等待帧；三语键静态扫描（含 `tiktokCaptureStateIdle`） |
| `tests/unit/tiktok-browser-relay.test.mjs` | 运行中 403 无事件 → `platform_refused`；晚到 403 后收到帧 → 正常 + 警告；浏览器关闭 → 同 recording 重连 |
| `tests/unit/tiktok-browser-login.test.mjs` | 403 保持 `logged_in` + `roomAccess=refused`；403+事件优先；未确认房间；重新登录清除 `expired`；`markCaptureRefused/Stopped` |
| `tests/integration/tiktok-session.test.mjs` | 403 无事件 → `TIKTOK_ROOM_REFUSED`、无 recording、`lastCapture`；403+事件 → SQLite；无确认 → `room_unconfirmed`；登录过期阻止启动；通道切换清除旧失败；PushFrame → SQLite |
| 全量 | `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` |

### 51.2 结果

| 运行 | 结果 |
| --- | --- |
| 定向 TikTok（unit+integration） | **103 passed / 0 failed / 0 skipped** |
| 全量 | **1050 passed / 0 failed / 0 skipped（561,359.30 ms，2026-11-16）** |
| `scripts/verify-exe.mjs` | **10/10**（Build ID `a463acfad051`，commit `ea950c0`） |
| `scripts/verify-tiktok-exe.mjs @aljazeeraenglish` | **23/23**（真实 6 chat / 3 可识别观众；自动监听 6；SQLite/AI/重启/四平台回归） |
| `scripts/verify-tiktok-browser-login.mjs` | **1/9 passed，0 failed，8 BLOCKED**（Chromium 被 DSH 作业对象终止） |
| 真实浏览器中继端到端 | **BLOCKED**，未验证 |

### 51.3 真实只读研究探针（不属于产品测试）

- 使用 `talkaboutdesign/tiklive` 同类的匿名 `ttwid` + `webcast-ws.tiktok.com` 协议，独立脚本（`tests/.tmp`，不提交）在 `@freefirelatino` 直播中 35 秒收到 **82 帧 / 78 msg 帧 / 469 chat / 19 gift / 1 enter response**。
- 这证明 TikTok webcast 事件通道在测试机器上可用且不要求登录；**不等于**浏览器中继真实登录验收，也不代表 LiveMemory 已接入该方案。
- 后续重复运行时 TikTok 未再签发 `ttwid`，说明该通道存在平台侧限流/变化；只记录首次成功证据。

### 51.4 未验证 / 不得宣称

- 真实登录后浏览器中继收到弹幕/礼物：BLOCKED。
- `room/enter` 403 的服务端具体原因（地区/账号/房间/请求上下文）：未确认。
- 真实断网、下播长跑、干净 Windows 账户、真实 UAC 双击、真实礼物投递：未验证。
- 免费本地方案未接入、未做 ToS/合规结论。

## 52. TIKTOK-M5：匿名本地 WebSocket 统一采集（2026-11-16）

### 52.1 新增/更新的自动化

| 文件 | 覆盖 |
| --- | --- |
| `tests/unit/tiktok-webcast.test.mjs`（新） | PushFrame 编解码（enter/hb/ack）、socket URL 参数（无签名/token）、ttwid 获取/缓存/持久化/限流重试、socket enter/心跳/ack/gzip/未压缩/控制帧、掉线/空闲/双 host 失败、旧 Profile 清理（有/无标记）、ttwid 存储校验 |
| `tests/unit/tiktok-local-adapter.test.mjs`（新） | 真实帧 → canonical chat（UID/msgId/原文/Unicode）、帧≠事件、历史跳过、连送合并/超时冲刷/停止冲刷、chat 与 gift 的 msgId 去重、掉线重连 + gap、两次离线确认、房间变化、ttwid 限流后恢复、控制消息只是一次观测 |
| `tests/integration/tiktok-session.test.mjs`（重写） | WebSocket → mapper → `EventIngest` → SQLite（`tiktok:<uid>`、昵称、原文、msgId、时间）、礼物最终数量/无金额、AI 包、重复 msgId、重连同 session、双房间独立、状态为单一路径/无 login、停止（两条停止路径）都显示 stopped、非直播拒绝 |
| `tests/integration/tiktok-monitoring.test.mjs`（重写） | 自动监听目标 → `tick` → 本地 adapter → recording；离线不建 session；未知 handle → MONITOR_NOT_FOUND；策略仍为 90 秒 |
| `tests/unit/tiktok-ui.test.mjs`（重写） | 单路径无登录面板、无 `/api/tiktok/login/*` 与 `/transport`、四项状态、旧键不存在、三语键一致、构建模块清单、`tiktokTransport` 设置被拒绝 |
| `tests/integration/api-auth.test.mjs` | 删除已下线路由的 401 断言；保留 status/room/connect/disconnect/retention |
| `tests/unit/tiktok-messages.test.mjs` | 新增 `isHistory` 解码字段（其余映射断言不变） |
| 全量 | `node --test --test-isolation=none "tests/unit/*.test.mjs" "tests/integration/*.test.mjs"` |

### 52.2 真实 30 分钟长测（独立验证脚本）

命令：

```text
node scripts/verify-tiktok-local-ws.mjs --room-id 7706695538414062349 --minutes 30 --reconnect-at-minute 12
```

| 指标 | 结果 |
| --- | --- |
| 窗口 | 2026-11-16 10:54:56 → 11:24:57（Asia/Shanghai），30.00 分钟连续 |
| 房间 / host | `aljazeeraenglish` / `7706695538414062349` / `webcast-ws.tiktok.com` |
| 连接次数 / 重连 | 2 / 1（第 12 分钟强制断线，第 1 次重试即成功；仍是同一 session） |
| 帧 / 事件批 / 控制帧 | 2427 / 2247 / 180 |
| 消息 / 历史回放跳过 | 8192 / 12 |
| 真实 chat | **706**；**110** 位可识别观众（110 个稳定 UID） |
| 昵称 / 原文 | 110 个昵称；408 条非 ASCII（Unicode/Emoji 原样） |
| 缺失字段 | UID 0 / msgId 0 / 原文 0 |
| 重复事件 | **0**（0 个重复 msgId） |
| 礼物 / 连送 / 订阅 | **0 / 0 / 0 → NOT-OBSERVED** |
| 最大静默 | 8,935 ms |
| 速率 | 80.9 帧/分、273.1 消息/分、23.53 弹幕/分 |
| 请求 | ttwid 0（复用缓存）/ 房间查询 0（直接用 room-id 启动）/ WebSocket 连接 2 |
| 报告 | `tests/.tmp/verify-local-ws-30m-v2/report.json`（临时目录，不提交） |

未映射消息（只计数、不写事件）：`WebcastMemberMessage` 4,619、`WebcastLikeMessage` 1,690、
`WebcastRoomUserSeqMessage` 883、`WebcastSocialMessage` 249、`WebcastBarrageMessage` 13、
`WebcastHotRoomMessage` 10、`WebcastAISummaryMessage` 6、`WebcastImDeleteMessage` 2。
礼物与订阅在该房间的真实运行中为 0，故标记 **NOT-OBSERVED**；不得据此宣称礼物已真实验收。

### 52.3 结果

| 运行 | 结果 |
| --- | --- |
| 定向 TikTok（unit + integration） | **72 passed / 0 failed / 0 skipped（6,293.84 ms）** |
| 全量 | **1019 passed / 0 failed / 0 skipped（290,038.02 ms，2026-11-16）** |
| `scripts/verify-exe.mjs` | **10/10**（Build ID `9b63b0018235`，commit `a0e6638`） |
| `scripts/verify-tiktok-exe.mjs @aljazeeraenglish` | **22/22 passed + 2 NOT-OBSERVED，0 failed** |
| 真实 30 分钟 | 见 §52.2；礼物/订阅 **NOT-OBSERVED** |

### 52.4 未验证 / 不得宣称

- 真实礼物、连送、订阅：本轮 **NOT-OBSERVED**（只有合成帧 + SQLite/去重测试）。
- 真实第二直播间并发：未执行（本轮只有一个可确认在播房间）。
- 真实断网（网卡/路由器）、真实下播长跑、干净 Windows 账户、真实 UAC 双击：未验证。
- 协议为非官方 web 协议，可能随平台变化失效；无续传游标，重连期间可能漏消息。

---

## 58. P41 / I18N-M2 十语言 AI 输出与独立输出语言（2026-11-16）

本轮验收重点不是 UI，而是 **AI 输出语言真的十语可用、并且与界面语言解耦**。

### 58.1 自动化（真实执行）

| 运行 | 结果 |
| --- | --- |
| 全量单元 | **747 passed / 0 failed / 0 skipped** |
| 全量集成 | **355 passed / 0 failed / 0 skipped** |
| 合计 | **1102 passed / 0 failed / 0 skipped** |
| `tests/unit/ai-prompt-locales.test.mjs`（新增 11 项） | 十语输出语言表完整；六个 prompt 面（系统 / 包内说明 / 记忆 / 分批汇总 / 分层摘要 / 修复）都含该语言规则；不串语言；Compact 示例本地化；受保护字段（viewer_id/message_id/seq/JSON）不被要求翻译；体积上限；Schema 十语接受、非法语言拒绝 |
| `tests/unit/ai-output-ui.test.mjs`（新增 5 项） | 设置页 AI 输出卡片六个键在十字典存在；`ctx.setAiOutputLocale` 走 PATCH；`setLocale` 不发送 `aiOutputLocale`；AI 中心默认取 `ctx.aiOutputLocale`；报告阅读语言独立 |
| `tests/unit/locale-registry.test.mjs`（更新） | `AI_OUTPUT_LOCALES` = 十码；三个 Schema 的 `locale.enum` 与注册表同步；未知语言降级 `en` |
| `tests/unit/locale.test.mjs`（更新） | `aiOutputLocale` 十码恒等、地区变体解析（`zh-HK`→`zh-TW`、`pt-PT`→`pt-BR`）；`follow-ui` 与显式偏好矩阵；非法值 → `follow-ui` |
| `tests/unit/settings-store.test.mjs`（更新） | `aiOutputLocale` 持久化、重启保留、界面语言变化不影响它、非法值 400；P41 前配置文件缺键 → `follow-ui` 且不写回 |
| `tests/unit/backup-format.test.mjs`（更新） | 备份白名单含 `aiOutputLocale`；旧备份缺键恢复为 `follow-ui`；未知键仍拒绝 |
| `tests/integration/ai-i18n-locales.test.mjs`（新增 4 项） | 10 语 session+memory 全链路（job/结果 locale、提示词语言、报告与事实正文、原文未变）；混合语言事实共存 + 同语言去重；界面/AI 独立矩阵；暂停→重启→恢复语言快照 |
| `tests/integration/ai-i18n-translation.test.mjs`（新增 1 项） | 9 个目标语言各自独立缓存行、原文/证据/时间戳不变、同语言 409 |
| `tests/integration/backup-restore.test.mjs`（更新） | `locale=ja` + `aiOutputLocale=ko` 备份→恢复后都在 |
| `tests/integration/ai-hierarchy.test.mjs`（更新） | 批次阈值随提示词体积自然移动后改为 ±4；模拟响应改为按 schema 上限引用每个批次（原实现的缺口是模拟数据缺陷，不是产品缺陷） |

### 58.2 真实 Provider（用户自己的 DeepSeek 配置，隔离目录）

| 项目 | 结果 |
| --- | --- |
| Provider | `deepseek` / `deepseek-flash`（capability session+memory 已通过） |
| 单场报告 | `ko` / `zh-TW` / `de` / `pt-BR` **4/4 通过**：job 与结果 locale 正确、目标文字脚本命中、协议键完整、0 未知字段、原始弹幕未变 |
| 长期画像 | `ko` **7 条韩语事实**（기타 / 기타 코드 연습 / 기타 연습 의지 …）；`de` **7 条德语事实**（Gitarre lernen / Gitarrenfortschritt / Gitarre üben – Fortsetzung …） |
| 跨语言续写 | 同一观众已有韩语事实时，德语任务按 `guard` 复用韩语 topic 做 confirm，摘要用德语 → 方案 B 行为在真实模型上成立 |
| 请求与用量 | 共 **12 次真实请求**；可核对 usage **44,486 input / 4,450 output tokens**（另 1 次脚本 bug 造成的重跑未计入） |
| 工具 | `scripts/verify-ai-i18n-live.mjs`（`--reuse` 零成本复验；报告写入 `tests/.tmp`，不含聊天/密钥） |
| 质量口径 | 只做机器判据；**无母语签收人**，不得写成母语质量通过 |

### 58.3 Windows EXE

| 项目 | 结果 |
| --- | --- |
| 构建 | Build ID `ad32fe5cc7fb` / commit `b24f52f` / `99,198,976` bytes / SHA-256 `4434a20f…` / Manifest `requireAdministrator` |
| `verify-exe` | **11/11**（含 i18n：十语字典 200、`locales.aiOutput` 十项、`aiOutputLocale=follow-ui`、`effective.aiOutputLocale` 有效） |
| `verify-help-exe` | **14/14**（十语言 112 键 × 10） |
| `verify-ai-token-exe` | **16/16**（分批、断点续跑、恢复不重发已完成批次） |

### 58.4 未验证 / 不得写成 PASS

- `es` / `fr` / `id` / `en` 的真实 Provider 输出：**未逐语言验证**（提示词与 Schema 由自动化覆盖）。
- 翻译缓存的真实 Provider 运行：**未执行**。
- 十语言母语人工审校、十语言真实浏览器截图矩阵、逐语言控制台 `chcp 65001`：**P42**。
- 干净 Windows 账户、真实双击 UAC：**未执行**。

## 59. OpenCode Provider（2026-11-18）

### 59.1 新增自动化

| 文件 | 用例 | 覆盖 |
| --- | --- | --- |
| `tests/unit/opencode-provider.test.mjs` | 12 | Provider 目录与两个 Region、官方 Endpoint、Bearer/UA/session 头、流式 `include_usage`、Go 缺头前置失败、payg 不强制、Anthropic 适配器头、`MissingSessionID` 映射、模型列表 URL（payg/go）与解析、价格、session 确定性与隔离、`usage.cost` |
| `tests/integration/opencode-provider.test.mjs` | 3 | 真实 HTTP 路由下的 Provider 选择与配置、能力检测 5 个请求共用检测 session、分析重试与“重启 + Resume”复用任务 session、两个并行任务 session 隔离 |

### 59.2 全量回归

| 运行 | 结果 |
| --- | --- |
| 全量单元 | **856 passed / 0 failed / 0 skipped**（23,973 ms） |
| 全量单元 + 集成 | **1,241 passed / 0 failed / 0 skipped**（328,824 ms，`--test-isolation=none`） |
| 说明 | 首轮 `memory-privacy` 保留断言因测试夹具使用真实 `received_at` 而失败，已固定到合成时间线；次轮 `ai-memory-output-recovery` 批次计数偶发时序抖动，单跑 8/8 通过；第三轮全量通过。未改任何产品断言。 |

### 59.3 未验证

- **未提供真实 OpenCode API Key**：没有真实推理、真实 200/429/5xx、真实输出、真实账单。
- 免费层模型对第三方客户端 403。
- `json_schema` 未声明；`temperature: false` 模型（Claude 系列）的 Console 翻译行为未验证。
- Windows EXE（v0.18.0）：Build ID `902109197d8b`、commit `3149ffc`、99,503,104 B、
  SHA-256 `285cfd82…2957f`、`requireAdministrator`；`verify-exe` **11/11**、
  `verify-help-exe` **14/14**、`verify-ai-token-exe` **16/16**。
  `dist/LiveMemory.exe` 已同步为同一 0.18.0 产物（`build/LiveMemory-0.18.0.exe` 保留同哈希副本）。

## 开发版实测结果

- 构建 `69525b7c7e92`（源代码 `45c8d8e`，0.21.0-dev.1）验证 Manifest 为 `requireAdministrator`。自动验收在只调整 Manifest 的 asInvoker 副本和隔离库执行。新版和原正式版的 SHA-256 分别为 `1e127bf4f171599b711c77680ff77c7a6b39ffca8638a10c85cc56b1c54aaca2` 和 `43b16d6462aa3d1fe703d343aa27a17074c08c0bae603cc1c38e382907784b77`。
- EXE 功能测试通过会话 Cookie、无 Cookie 拒绝、Schema 16→17 备份、SRT 导入去重、真实归档候选检查、3,101 条日语自动字幕、34,514,915 B 独立音频、15 秒真实授权片段 Whisper 转录 3 条。独立音轨的完整性和解码由同一样本的 FFmpeg 长音轨对照核验，转录引擎全量长测待做。
- Windows 便携提取器下载字幕时，原生 HTTP 路径出现连接超时；从同一已获准元数据由 LiveMemory 的 HTTPS 客户端读取正文后通过。媒体用便携提取器的音频专用格式，禁用修复程序及外部解码器。全段内置 HTTPS 下载曾首字节超时，便携提取器原生下载通过。
- 正式 v0.20.0 库在无活动 sidecar 时只读复制到测试区，副本 `quick_check=ok`。仅副本升级，Session、events、viewers、viewer_memories、memory_facts、ai_results 六张表行数一致。副本验收后清理。
- Chrome 新卡排版在展示可选提取器和语音控件的情况下分两轮覆盖十语言各 1280px 亮色、390px 暗色，20 条记录均无卡片或页面横向溢出。独立轮次通过真实页面导入和 B/C 操作，AI Provider 为模拟。连续多次切换浏览器测试导航发生过超时，分批补测通过。
- YouTube.js 18.3.0 匿名对照在真实样本得到页面信息，但字幕调用失败，伴随上游解析器结构提示。官方字幕下载依赖编辑权限和 OAuth，此版不启用。现有直接运行轨道来源采用已验的免登录伴随提取器。
- 打包提交 45c8d8e 全量 Node 回归 1,401 通过、0 失败、2 跳过（真实 Credential Manager opt-in），412.53 秒。Windows 通用 EXE 冒烟 11/11。初跑曾遇启动解包路径 ACL，以独立测试应用目录复跑完成。
