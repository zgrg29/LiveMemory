# 发布历史与验收证据（RELEASE_HISTORY）

本文件归档**已经发生的发布**及其可追溯证据：Tag、Commit、GitHub Release ID、资产大小与
SHA-256、自动化结果和已知限制。它是历史记录，不是当前发布规则。

- 当前可重复执行的发布流程见 [`docs/RELEASE.md`](RELEASE.md)。
- 当前工程状态与待办见 [`docs/STATUS.md`](STATUS.md)。
- 逐版本功能变化见 [`docs/CHANGELOG.md`](CHANGELOG.md)。
- 每个版本的完整 Release Notes 在 [`docs/release/notes/`](release/notes/)。

> **证据优先级**：GitHub Release / Tag / 资产哈希是发布事实；本文记录当时的验收结果。
> 历史版本的测试数量、EXE 大小与限制不得被当作当前版本的验收要求或当前功能承诺。

## 版本总览

| 版本 | 类型 | Tag / Commit | GitHub Release | 发布资产 | 状态 |
| --- | --- | --- | --- | --- | --- |
| v0.23.0 | 正式版（历史原文检索） | v0.23.0 / 0b5a296 | 485864966 | EXE、校验与来源 | Published / Latest |
| v0.23.0-dev.1 | 开发预发布 | v0.23.0-dev.1 / eb61e95 | 485828153 | EXE、校验与来源 | 公开下载已核对 |
| `v0.22.0` | 正式版（语音架构与文档整理） | `v0.22.0` → `fdc59fc` | `480220332` · 2026-12-13T08:27:31Z | `LiveMemory.exe` + `SHA256SUMS.txt` + `build-provenance.json` | Published |
| `v0.21.4-rc.1` | Windows 独立发行测试预发布 | `v0.21.4-rc.1` → `3d24444` | `479544555` · 2026-12-12T14:36:07Z | `LiveMemory.exe` + `SHA256SUMS.txt` + `build-provenance.json` | Pre-release · 当时 Latest 为 v0.21.0 |
| `v0.21.3-rc.3` | 长直播汇总恢复测试预发布 | `v0.21.3-rc.3` → `ae7e2ff` | `479432684` · 2026-12-12 | `LiveMemory.exe` + `SHA256SUMS.txt` | Pre-release · 当时 Latest 为 v0.21.0 |
| `v0.21.2-download-test.1` | 预发布（语音最终汇总与自动恢复） | `v0.21.2-download-test.1` → `653fc2f` | `479189545` · 2026-12-12T05:27:42Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Pre-release · 当时 Latest 为 v0.21.0 |
| `v0.21.0` | 正式功能版（YouTube 语音分析与综合报告） | `v0.21.0` → `a692b1c` | `476641267` · 2026-12-10T12:32:35Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published · 发布时为 Latest |
| `v0.20.0` | 正式功能版（AI Provider 扩展与模型目录） | `v0.20.0` → `bb32cd9` | `473871490` · 2026-12-08T14:39:42Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.19.5` | 正式补丁（长期运行与控制台授权） | `v0.19.5` → `c765b67` | `473410186` · 2026-12-08T08:10:05Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.19.4` | 正式补丁（Flexible Memory Updates & Report Translation Fixes） | `v0.19.4` → `90fe50e` | `456754532` · 2026-11-24T12:48:10Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.19.1` | 正式补丁（Windows Credential Storage Fix） | `v0.19.1` → `04b30b7` | `450272261` · 2026-11-18T16:43:01Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.19.0` | 正式发布（AI Provider Reliability Update） | `v0.19.0` → `50920d1` | `450031601` · 2026-11-18T13:32:13Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.18.0` | 正式发布（OpenCode AI Provider） | `v0.18.0` → `3149ffc` | `449956670` · 2026-11-18T12:30:18Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.17.0` | 正式发布（快手预览组件；在线采集未开放） | `v0.17.0` → `5807e3e` | `448828056` · 2026-11-17T15:31:37Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.16.0` | 正式稳定版（Kick） | `v0.16.0` → `c6c1ee4`（构建提交 `4a2bcd6`） | `448187380` · 2026-11-17T05:32:48Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.15.0` | 正式稳定版（十语言） | `v0.15.0` → `e07233c` | `447343485` · 2026-11-16T17:09:41Z | `LiveMemory.exe` + `SHA256SUMS.txt` | Published |
| `v0.14.0` | 正式稳定版（五平台） | `v0.14.0` → `d268cf9` | `446701465` · 2026-11-16T07:01:11Z | `LiveMemory-v0.14.0-windows-x64.zip` + `SHA256SUMS.txt` | Published |
| `v0.13.2-rc.0` | RC0 预发布 | `v0.13.2-rc.0`（lightweight）→ `f14a932`（构建提交 `cb28624`） | `445425123` · 2026-11-14T16:22:25Z | `LiveMemory-v0.13.2-rc.0-windows-x64.zip` + `SHA256SUMS.txt` | Published |

---

## v0.23.0 · 2026-12-17 · 正式发布

[GitHub 485864966](https://github.com/zgrg29/LiveMemory/releases/tag/v0.23.0) 于 2026-12-17T05:07:15Z 发布为 Latest，draft 和 prerelease 均为 false。附注标签 c4b5ca6358225797f6f67d53fb3aac4656c7668b 指向 0b5a296f729c903fcf752c1e2418f8942994f100。Build 2b13bddfa487，Schema 18，requireAdministrator。三语正文与标签内文件 SHA-256 均为 b84440ea1d1cb8019f399008b47f3d14f577123f7a9274f215ecfd832d67ba78。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| LiveMemory.exe | 161321472 | 022274cb814b51bb0f06c25940b8f7c1663ffd351f494467ca15b231fff729ce |
| SHA256SUMS.txt | 81 | a965bbb4d0e9081046629a46f533417affd6e3c58ef37a4ec7a30d32b560f57e |
| build-provenance.json | 36463 | 1fee76826b5739af741e4803bd7306245e6a5dea73e07f5953dc3be456f22a2a |

匿名下载三件资产逐字节一致。v0.22.0 与 v0.23.0-dev.1 的发布及资产 ID 未变。用户实际验收的是预发布版。重新构建后 293 个嵌入文件仅版本和构建信息变化，288 个源码文件逐一核对。Windows x64、Node v24.24.0 全量 1,624 通过、0 失败、2 跳过。隔离副本 EXE 11 项、字幕认证与迁移备份和本地导入、启动器十语帮助、十语浏览器检索布局 200 项通过。原件 UAC 与完整 Windows 兼容性矩阵未验。详见[测试环境与复测](../log/2026/12/2026-12-17-stable-023.md)。

## v0.23.0-dev.1 · 2026-12-17 · Pre-release

[GitHub 485828153](https://github.com/zgrg29/LiveMemory/releases/tag/v0.23.0-dev.1) 已公开。Tag 指向 eb61e95dfe03f7b3bda4d6766334ab12d795c7f2，Build 4b3b2c6c08bb，Schema 18，requireAdministrator。三语正文与 Tag 内文件 SHA-256 均为 ae42d50bc77629481264740cb6cd372c82a8a9b45fbd87024d95dfb86508d82c。匿名下载逐字节核对通过。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| LiveMemory-0.23.0-dev.1.exe | 161321472 | 63cc5a1428d9d007df4482680ee61fb24724438dc0bb7273645f49f477c04fab |
| SHA256SUMS.txt | 94 | 1546e6280e603734b2c30f4f5ad055cd4112763448650d8dcbe6a6fbbd8205ca |
| build-provenance.json | 36475 | aa1500f7fe3fa4f6125078a458437a63429e0ebacb310f2bed849474ff939e67 |

复测 36 项通过。最终 EXE 的隔离 asInvoker 副本通过中文检索、上下文等 10 项布局检查。真实历史库、原件 UAC、干净系统、SmartScreen 和 Edge 全矩阵待验。Latest 仍为 v0.22.0，原资产 ID 不变。

## v0.22.0 · 语音架构与文档整理（2026-12-13）

- [GitHub 正式 Release](https://github.com/zgrg29/LiveMemory/releases/tag/v0.22.0)，ID `480220332`，发布时间 `2026-12-13T08:27:31Z`。发布核对时为 Latest，`draft=false`、`prerelease=false`。
- Annotated Tag 对象 `d4ea38eaa46c4d667afdf7731f30838f79f27b74`，目标与 EXE 内嵌来源均为 `fdc59fcf680da79f42ec1bf89ba04e652ec58357`。此后 main 的发行提交仅变更 Markdown。复用人工验收文件，未重新构建。
- 本机发行目录 `dist/release-v0.22.0/`。Build `db5d56cc587c`，Node.js 24.24.0，Manifest `requireAdministrator`，Schema 18。Release 正文与 main 发布说明 SHA-256 一致，为 `188b97b0efbf8b96444cbc44f607ee070fbc139c952066ad8a9b6ab0095602c4`。
- 以下三个公开资产通过重新下载核对，大小与 SHA-256 均与本地一致。

| 资产 | 资产 ID | 字节 | SHA-256 |
| --- | ---: | ---: | --- |
| `LiveMemory.exe` | `873741669` | 161,265,152 | `487d24cb0e9924382dcefd72dd90559bbcbf82fbeb09556f5102ba8211a162fc` |
| `SHA256SUMS.txt` | `873746020` | 81 | `9dacfd88c4a57d3bbce9bd6b8b777db0be9fdd76940054aa1554e78fc94bbee1` |
| `build-provenance.json` | `873746082` | 35,457 | `9f6269b776b06dc62b6820ecf9016562f57556a1e871a543fb04f06bc5f6b027` |

- 最终源码自动化 1,617 通过、0 失败、2 跳过，197.36 秒。合成媒体适配合同 4/4。同运行时的上一份候选已验隔离启动、真实归档和 Whisper。用户亲自使用并通过最终发行原件的功能验收。
- 本机应用程序控制策略拦截最终原件的自动化测试副本。干净 Windows UAC、下载信誉、SmartScreen、Chrome/Edge 完整布局矩阵仍待验证。仅 v0.22.0 的例外授权和原始证据见 [测试计划](TEST_PLAN.md)。

## v0.21.4-rc.1 · Windows 独立发行（2026-12-12）

- [GitHub 测试预发布](https://github.com/zgrg29/LiveMemory/releases/tag/v0.21.4-rc.1)，Release `479544555`，`draft=false`、`prerelease=true`。Tag object `2c67251e57322b48f7ff9cfda480765976d2ffc9` → `3d24444f5979b64e840996c42dff5f629779758a`。Release body SHA-256 `ef76af4dfde180e7ab33d333193f734973c462430ef900360bea3f7e8f302708`。
- Windows x64 Build `d7f9f40c2a24`，Node 24.24.0，`requireAdministrator`，Schema 18。本地目录 `dist/release-v0.21.4-rc.1/`。以下三个公开资产已重新下载，大小与 SHA-256 均等于本地文件。

| 资产 | 字节 | SHA-256 |
| --- | ---: | --- |
| `LiveMemory.exe` | 161,260,544 | `ba7738b89e1a8db10bb01ec8e5237a81f701067c240a2c74fc0cbb11ebc60b0b` |
| `SHA256SUMS.txt` | 81 | `3103a58fc2fd9a05ea2cfef297b7cbf706a1ad4e2ae76a77f9cbb8415ed06889` |
| `build-provenance.json` | 35,178 | `8419e01feb564db9c975a005b7c24a13fdedaff81e787ef54c87178b762ef687` |

- 回归 1,611 通过、2 个旧基线同样复现的 ACL 删除失败、2 跳过。启动 11/11、帮助 14/14、真实字幕和音轨、组件修复及 Whisper 通过。干净 Windows 和人工门禁仍未完成，正式 Latest 仍为 v0.21.0。见 [测试计划](TEST_PLAN.md)。
- 重新核查旧 `v0.21.3-rc.3`。Tag 指向 `ae7e2ff`，公开 EXE 等于本地 `release-v0.21.3-rc.4` 中的验收文件。旧同名 `release-v0.21.3-rc.3` 本地文件的 SHA-256 则以 `dc1edc86` 开头，与公开 EXE 不同。新版发布前同时核对目录、Tag、来源与验收摘要。

## v0.21.3-rc.3 · 长直播汇总恢复（2026-12-12）

- [v0.21.3-rc.3](https://github.com/zgrg29/LiveMemory/releases/tag/v0.21.3-rc.3) 为测试预发布，Release `479432684`，Tag 指向源码 `ae7e2ff`，公共下载和 SHA-256 文件已重新核验。正式 Latest 为 `v0.21.0`。
- Windows x64 Build `264218438a76`，Node 24.24.0，`requireAdministrator`。EXE 159,452,160 B，SHA-256 `7724ac507b737dd419f244e695fb87e1b5d136dd853eda7ae385e78ed1a5ed18`。本地资产及来源记录位于 `dist/release-v0.21.3-rc.4/`。
- 指定 197 段真实 DeepSeek 任务在隔离 EXE 上恢复完成，Chrome 三视角通过。EXE 启动 11/11，帮助 14/14，字幕鉴权、备份升级与导入通过。自动化验证使用仅修改 Manifest 的执行副本。
- Edge 下载信誉、人工 UAC 与干净 Windows 尚待验收。测试预发布保持 Latest 不变。

## v0.21.2-download-test.1 · 语音最终汇总与自动恢复测试（2026-12-12）

- [GitHub Pre-release](https://github.com/zgrg29/LiveMemory/releases/tag/v0.21.2-download-test.1)，ID `479189545`，Tag 指向构建提交 `653fc2fffab4818d4220d740bb90a789a12fcd1d`，Build `355f7f374aaa`，`requireAdministrator`。
- EXE **159,436,800 B**，SHA-256 `d087779467d1d878619e1ba0c763adbd861a93f00bf8faaa8751fdeabe721e3d`；`SHA256SUMS.txt` **81 B**，SHA-256 `e2548e50b6f9b5a9ec84822531304fa3914f71fe4e6ee19daadb55c90d8a6532`。GitHub 资产 API 报告的 `digest` 与本地一致。
- 内容：语音摘要目标/软/硬长度预算、code point 长度、字段级定向压缩、请求/重试预算持久化、同节点重复错误停止、重启自动恢复、任务详情诊断。Schema 18，无迁移；旧报告/分段/译文兼容。
- 定向与全量：`transcript-limits-repair` 7/7、`transcript-recovery` 2/2、`transcripts` 11/11；全量单次 1,435 通过、1 个沙箱 `spawn EPERM`、2 跳过，失败文件在正常进程权限下 15/15。`verify-exe` 11/11、`verify-help-exe` 14/14、`verify-transcripts-exe` 通过。
- 真实恢复：发布 EXE 在隔离副本完成 `ses_01M9JAGZ5HXD426HYNFA`：失败 41/5 → complete，66 请求 / 151,175 输入 / 24,783 输出；语音摘要 702 字符、综合摘要 362 字符；生产库未写。
- 公开资产重新下载：EXE 159,436,800 B / SHA-256 `d087779467d1d878619e1ba0c763adbd861a93f00bf8faaa8751fdeabe721e3d` 与本地一致；`SHA256SUMS.txt` 81 B，内容一致。
- **正式发布门禁未通过**：沿用 v0.21.1 的 Edge/Defender 下载信誉问题；未创建正式 `v0.21.2` Tag，未把 Latest 从 `v0.21.0` 晋级。干净 Windows、人工 UAC、真实浏览器十语矩阵仍未验收。

## v0.21.1-download-test.2 · 管理员版下载验证（2026-12-11）

- [GitHub 测试预发布](https://github.com/zgrg29/LiveMemory/releases/tag/v0.21.1-download-test.2)，ID `477672995`，构建提交 `1e11895869881570757dfa34c5ce7bffc3747948`。最终 PE Manifest 直接读取得 `requireAdministrator`、`uiAccess=false`。本地文件位于 `dist/release-v0.21.1-admin/LiveMemory.exe`。
- EXE SHA-256 `745eee15c9690e9b5407f7ecc9259a1d2991c7df18a6c1225461014308ef4ba6`。本机 Defender 实时保护开启，引擎 `1.1.26110.6`，定义 `1.465.34.0`，对相同哈希的 EXE 副本按需扫描无检测记录。
- GitHub 公开下载的 EXE 摘要与本地一致。Edge 实测下载该管理员版时仍提示“通常不会下载 LiveMemory.exe”，未选择保留。干净 Windows 上的 UAC 启动与 Chrome 验收未完成，正式 `v0.21.1` Tag 和 Latest 晋级未执行。

## v0.21.1-download-test.1 · 临时下载验证（2026-12-11）

- [GitHub Pre-release](https://github.com/zgrg29/LiveMemory/releases/tag/v0.21.1-download-test.1)，ID `477661430`，构建点 `790ce102b39fa83bfa4ed0a5784cfaabbf664fc3`，Build `0ac8c450e959`。正式 Tag 与 Latest 晋级未执行。
- 原始 EXE 为 159,389,696 B，SHA-256 `63818164e0203b5ea41ae526310d56c417843e2b72d322a1841e34aa25953923`。同提交、同输入在新 staging 重新生成的 EXE 逐字节匹配。通过公开链接另行重新下载并核对摘要成功。
- 附带 `SHA256SUMS.txt` 81 B 和 `build-provenance.json` 34,580 B，GitHub 报告的 SHA-256 分别为 `af333b7162dfc9dcd27f4229ca5a2b6a1d32f44a7e7fdcf7238228444913c075` 与 `ee4b5af53d3c37e81c2dbad9c57f07af752a37d446e9af2663072dd7cc4f16ca`。
- 候选原始字节通过 Windows 启动验证 11/11、环回会话授权、旧库迁移备份、本地字幕导入及 Whisper 合成音频转录。未做在线音频回放与真实付费 AI 请求。
- Defender 引擎 1.1.26110.6、定义 1.465.34.0。相同配置下 v0.21.0 原始发布文件副本复现威胁 ID 2147780195。v0.20.0 原件副本、v0.21.0-dev.10 和 v0.21.1 候选副本均无本轮按需扫描检测记录。
- Edge 以公开测试链接下载候选，完成阶段提示“通常不会下载 LiveMemory.exe”。保留浏览器保护处理，无绕过。Chrome 已触发下载，但无法取得完整下载或告警的可核验证据，工具不允许访问 Chrome 下载页。干净 Windows 双击及系统 SmartScreen 启动门禁待验。本机没有可用 Windows Sandbox。

---

## v0.21.0 · YouTube 语音分析与综合报告（2026-12-10）

- [GitHub Release](https://github.com/zgrg29/LiveMemory/releases/tag/v0.21.0)，ID `476641267`，发布时间 `2026-12-10T12:32:35Z`，Published / Latest，Draft 和 Pre-release 均为 false。
- Annotated Tag `v0.21.0` 对象 `7be0a6ea4bbf82fb7d3e3d0cc8b559d7b4afe7b2`，构建源及 Tag 目标 `a692b1c2d2d69b8d3f300781f392734d630ff2e3`，Build `679b40d6e74e`，Manifest `requireAdministrator`，Schema 18。
- `LiveMemory.exe`（资产 `860299727`），162,105,344 B，SHA-256 `b4125f51e975615504f8a2d73fc032add3871fd2a5415f71e9510c4142c0cc49`。
- `SHA256SUMS.txt`（资产 `860304390`），82 B，SHA-256 `915281939c2fc664db59e2dd5028ff390b7c44720f24a905becce89f61644b8a`。
- 两件公开资产重新下载后与本地大小和摘要一致。公开 Latest 跳转到本版，远端 README 与 Tag 目标已核对。发布正文与仓库文件一致，SHA-256 `871a4624e0a72157f42145bc932676bc38dd4664e14d6c50399068284f15d8fc`。
- 最终源码全量 1,425 通过、0 失败、2 跳过，共 1,427 项，413.78 秒。正式 EXE 隔离运行 11/11，十语 CLI 10/10，语音专项通过授权、旧库升级备份、字幕导入及 Whisper（3 条字幕）。详见 [测试计划](TEST_PLAN.md)。
- 历史报告质量、跨来源时间对齐、真实整场及无字幕长音轨、干净 Windows、人工 UAC 与 SmartScreen 留待后续验证。现有正式实例及用户数据库未用于验收。

## v0.20.0 · AI Provider 扩展与模型目录（2026-12-08）

- [GitHub Release](https://github.com/zgrg29/LiveMemory/releases/tag/v0.20.0)，ID `473871490`，发布时间 `2026-12-08T14:39:42Z`，Published / Latest。Draft 与 Pre-release 均为 false。
- Annotated Tag `v0.20.0` 对象 `b58ece74a59de23f47cb469ba7edfdbf21b49074`，构建源及 Tag 目标 `bb32cd96c78cb7c13b1a541b644b96aec5250ffd`，Build `da6631fbf3dd`，Manifest `requireAdministrator`。
- `LiveMemory.exe`（资产 850861491），99,897,344 B，SHA-256 `43b16d6462aa3d1fe703d343aa27a17074c08c0bae603cc1c38e382907784b77`。
- `SHA256SUMS.txt`（资产 850864822），81 B，SHA-256 `622d144bafe0d7cbf4b271d55a5448252d3ba89dea9ce7d6caf51d52f0263041`。
- 两个公开资产重新下载，大小与 SHA-256 均与本地一致。发布说明 SHA-256 `e1a21946a14d5acbcda619101485fc13215a00f62f07aafd948218be83b2a5d1`，与仓库正文一致。
- 全量 1,396 通过、0 失败、2 跳过（共 1,398，516.39 秒）。单元 951/951（36.94 秒），集成 445 通过、2 跳过。另行启用的真实 Credential Manager 2/2。 首轮全量有一次记忆非连续批次断言失败（已保存 3 批，预期 8 批），该用例隔离复测及第二轮全量均通过，原断言未改。此前 YouTube 固定日期夹具修复由 v0.19.5 合并引入，本轮全量已通过。
- 正式 EXE 验收：Provider 29/29、记忆与翻译 11/11、帮助 14/14、控制台认证 13/13、备份恢复 13/13、CLI 十语 10/10。 浏览器正式 EXE 矩阵首轮 439/440，单次简中 820px 帮助页仍在初始化，目标帮助页按原断言等待页面就绪后复测 3/3；设置页十语三宽度明暗专项 80/80。
- 尚待真实商业 API、交互 UAC、干净 Windows、SmartScreen 与真实休眠唤醒验收。

## v0.19.5 · 长期运行控制台授权（2026-12-08）

- 全量默认跳过的两个 Windows Credential Manager 实机用例另外显式启用，2/2 通过。
- [GitHub Release](https://github.com/zgrg29/LiveMemory/releases/tag/v0.19.5)，ID `473410186`，`2026-12-08T08:10:05Z`。Published，Latest。
- `v0.19.5` annotated Tag 对象 `2d14bf54bc0b13178f8cf8dfedf86d475de6b257`，目标和构建源均为 `c765b677653fd0be43dddc1d4198d2c86c0e7ded`，Build `a0b6ec79c6a3`，Manifest `requireAdministrator`。
- `LiveMemory.exe`（asset 849443009），99,858,944 B，SHA-256 `607620a1467c2ccd8ae161994e01d35e848e445c745acf23e3eebb4695e5c83e`。
- `SHA256SUMS.txt`（asset 849445705），82 B，SHA-256 `5c786a3d13ad3efa708a992f96b54a884b24a325719b278ff1def9eeeb84d1ba`。
- 实际访问公开发布页面并重新下载两件资产，字节数和 SHA-256 均与本地文件一致。Release Notes 与仓库正文一致（LF SHA-256 `3ae2706e5add111956d39916e089a4ca942e8f448bae6228bdb9bd8ab86fe2d3`）。
- 全量 1351 通过、0 失败、2 跳过。 最终 Windows EXE 授权 13/13。v0.19.4 写入的独立 Windows Credential Manager 测试凭据在 v0.19.5 读取并用于经认证的环回模拟 Provider 请求，已清理测试条目。旧数据库、历史与设置通过隔离升级。真实 Chrome 的独立浏览器进程退出并重开后恢复授权。
- 首轮并行套件出现过一例 YouTube 模拟生命周期计时失败。相关产品代码和断言未变，旧基线和发布版各三次隔离重跑通过，正式单进程全量通过。
- 交互 UAC、物理 Windows 休眠唤醒、干净 Windows、自然标签页丢弃和完整十语视觉矩阵仍待人工/独立环境验收。

## v0.19.4 — Flexible Memory Updates & Report Translation Fixes（2026-11-24）

用户明确授权发布；包含原本仅本地交付的 v0.19.2–v0.19.4 修复。没有更改已验收运行时或重新构建 EXE。

| 项目 | 证据 |
| --- | --- |
| Release | [LiveMemory v0.19.4 — Flexible Memory Updates & Report Translation Fixes](https://github.com/zgrg29/LiveMemory/releases/tag/v0.19.4) |
| Release ID / 状态 | `456754532`；draft=false / prerelease=false / latest=true |
| 发布时间 | `2026-11-24T12:48:10Z`（北京时间 20:48:10） |
| Tag | annotated `v0.19.4`；object `03f3f94771e9ac5e0717391669b7a3686090d5ba` → `90fe50e6008946f3ba88c59507b3dbc8de82807d` |
| 构建 | `818662d4cbe5c7b127eeffad5e6a689657b6cc5b`；Build `3ada1d72c57a`；src/package.json 与 Tag 无差异；Manifest requireAdministrator |
| EXE | `LiveMemory.exe`（asset 787172944）；99,856,384 B；SHA-256 `db32a085afd02d0854e400b36927d97735a4f4e74fb4e612ba14dab2d45294c4` |
| 校验文件 | `SHA256SUMS.txt`（asset 787176179）；82 B；SHA-256 `23c7262094b94515d4a959d52ff7bca54314d712f9719f7e250bd36380b2283f` |
| Release body | 与 Tag 中 docs/release/notes/v0.19.4.md 一致；SHA-256 `a480fa2dad7931951a108a71bf107b69c244eb6979cda94c6718babcc11bfa81` |
| 重新下载 | EXE 与校验文件均从公开下载地址重新读取，大小和 SHA-256 与本地相同；latest API 指向 456754532 |
| 全量 / EXE | 1,348 pass / 0 fail / 2 skip（344,365.0507 ms）；EXE 89/89；发布前版本/Manifest/i18n 19/19 |
| 真实 Provider | 本轮生产服务小合成日语报告多批次完成/重开补齐/再次打开零请求；目标报告只读全缓存验证；不同于 EXE 模拟 Provider |
| 旧版本 | v0.19.1 Release 450272261 与历史资产未修改 |

**限制**：人工 UAC 同意/拒绝、干净 Windows、SmartScreen、浏览器自动打开/Ctrl+C 未重新人工验收；其他 Provider 未逐一付费。EXE 未签名，快手仍预览/采集禁用，部分平台事件 NOT-OBSERVED。发布说明已如实列出。

---

## v0.19.1 — Windows Credential Storage Fix（2026-11-19）

**范围**：把 AI Provider API Key 从自维护 AES JSON 凭据库迁移到 Windows Credential Manager，
修复部分 Windows 用户保存时遇到的 `AI_PROVIDER_CREDENTIAL_PERMISSION`；未改平台协议、
数据库 Schema（16）、金额/身份/去重、任务语言快照、UAC/Manifest。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.19.1 — Windows Credential Storage Fix` |
| Release ID / URL | `450272261` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.19.1 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-18T16:43:01Z` |
| Tag | annotated `v0.19.1`（object `721690b4b9bc5dd297390336e08193c8bfcf0803` → commit `04b30b7513601916c2284a1d48214ab2d63d3ccc`） |
| 发布提交 | `04b30b7513601916c2284a1d48214ab2d63d3ccc`（`chore: release Windows credential storage fix (v0.19.1)`） |
| 功能提交 | `a9c95d7`（`fix: store AI provider keys in Windows Credential Manager`）；验收文档 `f849ad0` |
| EXE | 99,609,088 B；Build ID `b66818d032b5`；SHA-256 `4d230f5f1f66302a68f3403e38bde5427827e6d7371b31f1e3121655cd369542` |
| `SHA256SUMS.txt` | 81 B；SHA-256 `7ca49114b520abb2c26551f3dc7dcb882b46890c5a3ce01af631f7fc2e092284`；内容 `4d230f5f…369542  LiveMemory.exe` |
| Manifest | `requireAdministrator` |
| 全量测试 | **1,294 passed / 0 failed / 2 skipped**（889 unit + 407 integration；2 skip 为 opt-in CredMan） |
| 真实 CredMan | **2/2**：保存/读取/更新/大 Key 分块/删除/旧 AES 迁移 |
| 十语言字典 | 10 × 2,379；键集/占位符/空值差异 0 |
| EXE 验收 | `verify-provider-save-exe` 24/24；`verify-exe` 11/11；`verify-help-exe` 14/14；`verify-ai-token-exe` 16/16 |
| Release body | 与 `docs/release/notes/v0.19.1.md` 逐字节一致（SHA-256 `9598aa50962dbb6997ed63d76d1dc791904f632a7cd4622269826e001308b391`） |
| 下载复核 | GitHub 重新下载：EXE 99,609,088 B / SHA-256 `4d230f5f…369542` 与本地一致；`SHA256SUMS.txt` 81 B / SHA-256 `7ca49114…092284`、内容一致；Release 页与 `/releases/latest` 200 |
| 旧版本 | `v0.19.0`（Release `450031601`）及更早资产未修改 |

**未验证 / 已知限制**：整机 Windows 重启、第二个 Windows 账户、真实 UAC over-the-shoulder、
组策略禁用 PowerShell/CredMan、干净 Windows 环境；快手仍为预览、采集禁用；部分平台事件
`NOT-OBSERVED`。

**相关记录**：`docs/release/notes/v0.19.1.md`、`docs/verification/RELEASE_CHECKLIST_v0.19.1.md`、
`docs/STATUS.md` §0.65、`log/2026/11/2026-11-19-v0.19.1-release.md`。

---

## v0.19.0 — AI Provider Reliability Update（2026-11-18）

**范围**：修复 v0.18.0 的 AI Provider 配置保存、错误提示、凭据存储可靠性与 OpenCode 兼容性；
未改直播平台协议、数据库 Schema（16）、金额/身份/去重、提示词、任务语言快照与 UAC/ACL。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.19.0 — AI Provider Reliability Update` |
| Release ID / URL | `450031601` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.19.0 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-18T13:32:13Z` |
| Tag | annotated `v0.19.0`（object `5e366a228a8fea5def069754285c0678e69efbfd` → commit `50920d1ebf8e2daf270b610d1f960737e781979c`） |
| 发布提交 | `50920d1ebf8e2daf270b610d1f960737e781979c`（`chore: release AI provider reliability update (v0.19.0)`） |
| 功能提交 | `a2d06e6`（`fix: make AI provider configuration saves reliable`）；文档 `5fbda2b` |
| EXE | 99,551,744 B；Build ID `252939f4d41b`；SHA-256 `901f92fd35274833456d9755fc77a7beabe7d33e3fb0c165fd6fd5a82bb64fc9` |
| `SHA256SUMS.txt` | 82 B；SHA-256 `9ee83678287d7ad4eafb7e867a3d91a17085a1a0fbdd55d43031d0a889ece952`；内容 `901f92fd…64fc9  LiveMemory.exe` |
| Manifest | `requireAdministrator` |
| 全量测试 | **1,269 passed / 0 failed / 0 skipped**（871 unit + 398 integration） |
| Provider 保存专项 | 14 unit + 13 integration；真实 EXE 14/14 |
| 十语言字典 | 10 × 2,373；键集/占位符/空值差异 0 |
| EXE 验收 | `verify-provider-save-exe` 14/14；`verify-exe` 11/11；`verify-help-exe` 14/14；`verify-ai-token-exe` 16/16 |
| 真实 OpenCode API | **未执行（无 Key）** |
| Release body | 与 `docs/release/notes/v0.19.0.md` 逐字节一致（SHA-256 `de9fe7ba9c4f18f4e725b0030802f44507641d3c6e3c5f8041e5123ece56d30f`） |
| 下载复核 | EXE 99,551,744 B / SHA-256 `901f92fd…64fc9` 与本地一致；`SHA256SUMS.txt` 82 B / SHA-256 `9ee83678…ece952` 内容一致；Release 页与 `/releases/latest` 200 |
| 旧版本 | `v0.18.0`（Release `449956670`）及更早资产不得修改 |

**未验证 / 已知限制**：真实双击 UAC、干净 Windows 账户、跨管理员账户 over-the-shoulder、
真实 OpenCode 付费推理、其他 Provider 真实付费验收；快手仍为预览、采集禁用；部分平台事件
`NOT-OBSERVED`。

**相关记录**：`docs/release/notes/v0.19.0.md`、`docs/verification/RELEASE_CHECKLIST_v0.19.0.md`、
`docs/STATUS.md` §0.63、`log/2026/11/2026-11-18-v0.19.0-release.md`。

---

## v0.18.0 — OpenCode AI Provider（2026-11-18）

**范围**：新增 OpenCode AI Provider（Pay-as-you-go / Go），复用现有 OpenAI-compatible
（Chat Completions）适配器；未改直播平台协议、数据库 Schema（16）、金额/身份/去重。
**没有真实 OpenCode API Key**，真实付费推理未验收；Go 未真实验收。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.18.0 — OpenCode AI Provider` |
| Release ID / URL | `449956670` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.18.0 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-18T12:30:18Z` |
| Tag | annotated `v0.18.0`（object `79a76e9dab2e895689d829d5a233bac013073d46` → commit `3149ffceb2252d457d7eb7a72659bdb6999cd0de`） |
| 发布提交 | `3149ffceb2252d457d7eb7a72659bdb6999cd0de`（`chore: release OpenCode provider (v0.18.0)`） |
| 功能提交 | `032508cdcbda7bad3d8c81893ce1e96ae06f2baa`（`feat: add OpenCode as a selectable AI provider`）；文档提交 `6dffc61`、构建记录 `adef993` |
| EXE | 99,503,104 B；Build ID `902109197d8b`；SHA-256 `285cfd822b9a6535d0998c98bc5c5d5eee8a502a71c96a3bc02c68d09e62957f` |
| `SHA256SUMS.txt` | 82 B；SHA-256 `0400aa9bffa2ca6f6b10d97cc454551c2b3f2dcfdd7527f8dc1f2f901e1b626a`；内容 `285cfd…2957f  LiveMemory.exe` |
| Manifest | `requireAdministrator` |
| 全量测试 | 856 unit + 385 integration = **1,241 passed / 0 failed / 0 skipped**（`--test-isolation=none`，344,314 ms） |
| OpenCode 专项 | **15 passed**（12 unit + 3 integration） |
| 十语言字典 | 10 × 2,351；键集/占位符/空值差异 0 |
| EXE 验收 | `verify-exe` **11/11**；`verify-help-exe` **14/14**；`verify-ai-token-exe` **16/16** |
| 真实 OpenCode API | **未执行（无 Key）** |
| Release body | 与 `docs/release/notes/v0.18.0.md` 逐字节一致（SHA-256 `50040e27dc64ae450d3fb31644d216e8e746bc7763160b1fe77212ea84fe6e96`） |
| 下载复核 | EXE 99,503,104 B / SHA-256 `285cfd82…2957f` 与本地一致；`SHA256SUMS.txt` 内容一致；Release 页与 `/releases/latest` 200 |
| 旧版本 | `v0.17.0`（Release `448828056`）与资产未修改 |

**未验证 / 已知限制**：无真实 OpenCode Key，真实推理、429/5xx、模型输出、账单与
`usage.cost` 未验收；Go 未真实验收；免费层模型对第三方客户端 403；`json_schema` 未声明；
部分模型 `temperature` 兼容性未验证；真实双击 UAC 与干净 Windows 账户未人工验证；EXE 未签名；
快手仍为预览、在线采集未开放。

**相关记录**：`docs/release/notes/v0.18.0.md`、`docs/verification/RELEASE_CHECKLIST_v0.18.0.md`、
`docs/STATUS.md` §0.61、`log/2026/11/2026-11-18-v0.18.0-release.md`。

---

## v0.17.0 — 快手 H5 预览（2026-11-17）

**范围**：新增第七个平台页签「快手」，定位为预览。URL 解析、H5 comment 适配器、SQLite、
单场 AI 分析、会话内长期画像、自动监控、异常恢复、十语 UI 与发布 EXE 已集成；**实时 H5
采集默认禁用**。六个已发布平台的协议、金额、身份、去重与保留策略未改；Schema 仍 16。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.17.0 — Kuaishou H5 Preview (Live Collection Disabled)` |
| Release ID / URL | `448828056` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.17.0 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-17T15:31:37Z` |
| Tag | annotated `v0.17.0`（object `4cf356a27ea73e402520bb0df0ccb38455c60bae` → commit `5807e3e7dcb183fdd09515baacf0c4193591a7c2`） |
| 合并提交 | `9ae4a37f406a79ce8ae8addeb6e74c3b2ad90cf9`（`merge: release Kuaishou H5 preview (v0.17.0)`） |
| 功能提交 | `d49047af32f18b271b00043c1e19db44dd796fb8`（`feat: integrate Kuaishou H5 preview with collection disabled`） |
| EXE | 99,492,352 B；Build ID `47b42dc8417b`；SHA-256 `58b21dc9cb362a8f4918924aae6ab12792b198ee342f0a805ddbcb8d830471ac` |
| `SHA256SUMS.txt` | 82 B；SHA-256 `dfa9716b10e291104877999a114197a2410a15164e7c2f5cf49303a377001879` |
| Manifest | `requireAdministrator` |
| 全量测试 | 844 unit + 382 integration = **1,226 passed / 0 failed / 0 skipped**（`--test-isolation=none`，336,443 ms） |
| Kuaishou 专项 | **49 passed**（unit 39 + integration 10） |
| 十语言字典 | 10 × 2,351；缺失/多余/占位符/空值/英文残留 0 |
| 真实浏览器 UI | **80/80**（10 语 × 1440/1024/820/390 × 明暗） |
| EXE 验收 | Kuaishou **10/10**；`verify-exe` **11/11**；`verify-help-exe` **14/14** |
| 真实 H5 / 真实 EXE 采集 | **未执行**（无书面许可） |
| Release body | 与 `docs/release/notes/v0.17.0.md` 逐字节一致（SHA-256 `3454b3d05d9b3d4ed6f37ac381741a743ae4bbc2c99e9bb529cd8f1180ae0e7b`） |
| 下载复核 | EXE 大小与 SHA-256 与本地一致；`SHA256SUMS.txt` 内容一致 |

**未验证 / 已知限制**：未取得快手书面许可，未进行真实 H5 采集、真实许可下长测、真实
下播→再开播；跨场/跨日 `userId` 稳定性未证明；礼物/点赞 `NOT-OBSERVED`；H5 无消息 ID、
无续传游标；真实双击 UAC 与干净 Windows 账户未人工验证；EXE 未签名。

**相关记录**：`docs/release/notes/v0.17.0.md`、`docs/verification/RELEASE_CHECKLIST_v0.17.0.md`、
`docs/KUAISHOU_H5_INTEGRATION.md`、`docs/STATUS.md` §0.60。

---

## v0.16.0 — Kick 支持与自动开播监控（2026-11-17）

**范围**：新增第六个直播平台 Kick（免登录公开聊天、KICKs/赠订、开播监控、自动录制）。
原五个平台、Schema 16、金额/身份/去重规则与任务语言快照语义未改。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.16.0 — Kick Support & Auto Live Monitoring` |
| Release ID / URL | `448187380` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.16.0 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-17T05:32:48Z` |
| Tag / 构建提交 | `v0.16.0`（annotated object `1fcbe2b`）→ `c6c1ee4cf9305cb9b0acec8074278222fd3b0b17`（`docs: release v0.16.0 and record the Kick release verification`）；构建提交 `4a2bcd6f5c54554cc20629257b3a548011cdf056`（`merge: release Kick as the sixth live platform (v0.16.0)`） |
| EXE | 99,342,336 B；Build ID `ac0daca067b3`；SHA-256 `d6c39ee259ed5b8f35c4174eede54c2dfc436bd49edcd57b18e50f1591118094` |
| `SHA256SUMS.txt` | 82 B；SHA-256 `08967360d0986ca89b130a006814c7905b0720bd64030e5b8f10a6bb45499543` |
| Manifest | `requireAdministrator` |
| 全量测试 | **1,177 passed / 0 failed / 0 skipped**（285,534 ms） |
| Kick 专项 | 75 passed；真实监控验收 16/16；Kick UI 20/20 |
| EXE 验收 | `verify-kick-exe.mjs` **27/27** |
| 下载复核 | 从 GitHub 重新下载 EXE，大小与 SHA-256 均与本地一致 |

**未验证 / 已知限制**：真实下播/下一次开播在 G5.1 窗口内未自然发生（状态机由集成测试覆盖）；
订阅/续订、开播/下播事件、Host、投票 `NOT-OBSERVED`；频道改名后轮询 slug 会 404；无续传游标；
KICKs 不换算法币；真实双击 UAC 与干净 Windows 账户未人工验证。

**相关记录**：`docs/release/notes/v0.16.0.md`、`docs/verification/KICK_G2_G5_ACCEPTANCE.md`、
`docs/verification/KICK_G5_1_MONITORING.md`、`docs/STATUS.md` §0.55。

---

## v0.15.0 — 十语言国际化（2026-11-17）

**范围**：界面语言从三种扩到十种，AI 输出十语，新增独立 `aiOutputLocale`、报告阅读翻译、
跨语言长期画像共存与十语言启动器/内置使用说明。**未新增直播平台**。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.15.0 — 10-Language Internationalization` |
| Release ID / URL | `447343485` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.15.0 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-16T17:09:41Z` |
| Tag / 目标提交 | `v0.15.0`（annotated object `75d238d`）→ `e07233cc1dababc138830bcd63d76f5eb5269338` |
| 合并提交 | `37a075e1f0e726742c9133dad8a4dad232effc6b`（`--no-ff`，父 `a70321c` + `07cfaf1`） |
| EXE | 99,200,512 B；Build ID `945bee868455`；SHA-256 `b8458ab75704ebedc44fc64ebe000ddf97828687bf1af7896266b219469c826e` |
| `SHA256SUMS.txt` | 81 B；SHA-256 `ea3f61201ff2c8c63b1c988eec8d0f5762c3addedd848ec7841028e461e3421a` |
| Manifest | `requireAdministrator` |
| 全量测试 | 747 unit + 355 integration = **1,102 passed / 0 failed / 0 skipped**（292,904 ms） |
| EXE 验收 | `verify-exe` **11/11**；`verify-help-exe` **14/14**；`verify-ai-token-exe` **16/16** |
| 十语言字典 | 10 × **2,271** 键；键集/占位符差异 0 |
| 真实 Provider | DeepSeek `deepseek-flash`：单场 10/10、画像 10/10、跨语言 4/4、翻译 5/5 + 失败回退（复用 P42 证据） |
| 下载复核 | 重新下载 EXE，大小与 SHA-256 与本地一致 |

**未验证 / 已知限制**：真实双击 UAC 与干净 Windows 账户未人工验证；十种语言无母语审校签收；
长报告多块翻译与真实 429 未覆盖；EXE 未签名；TikTok 礼物/抖音真实礼物/Twitch Bits 仍
`NOT-OBSERVED`。

**相关记录**：`docs/release/notes/v0.15.0.md`、`docs/STATUS.md` §0.51。

---

## v0.14.0 — 五平台正式发布（2026-11-16）

**范围**：在 Bilibili 与 YouTube 之外正式加入 Twitch、抖音与 TikTok；五平台、多房间并发、
长期观众画像、独立 AI 输出、备份恢复与三语界面。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.14.0 — Multi-Platform Release` |
| Release ID / URL | `446701465` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.14.0 |
| 状态 | `draft=false` / `prerelease=false` / `published_at 2026-11-16T07:01:11Z` |
| Tag / 目标提交 | `v0.14.0`（annotated object `ffc4a22`）→ `d268cf9b5c64d467872c55425bf6446bf614880c` |
| 发布包 | `LiveMemory-v0.14.0-windows-x64.zip`，35,977,845 B，SHA-256 `5d7b7e65eb3cea72156c5ecd97496c277427e1a33782d5b75b7a16dc09091188` |
| 包内 EXE | 97,769,984 B；Build ID `17f84b1956e1`；SHA-256 `6862079a025fa08d5b7fcf82c16cc3152fedbb7852866022dad4c96977bbe0d9` |
| `SHA256SUMS.txt` | 314 B；SHA-256 `11f89649fa77884725492bb75f366c651cfdd701b9a2600e9282d4388b8e8f07` |
| Manifest | `requireAdministrator` |
| 全量测试 | 687 unit + 347 integration = **1,034 passed / 0 failed / 0 skipped** |
| EXE 验收 | `verify-exe` **10/10**；`verify-p0-2-exe` **13/13**；`verify-ai-token-exe` **16/16** |
| 下载复核 | zip Range 请求 206、总长一致；`SHA256SUMS.txt` 200 且内容正确 |

**未验证 / 已知限制**：真实双击 UAC 与干净 Windows 账户未人工验证；真实手机扫码、真实礼物
未执行；TikTok 礼物/连送/订阅、抖音真实礼物、Twitch Bits/赠订仍 `NOT-OBSERVED`；界面仍三语。

**相关记录**：`docs/release/notes/v0.14.0.md`、`docs/STATUS.md` §0.46。

---

## v0.13.2-rc.0 — RC0 预发布（2026-11-14）

**范围**：RC0 稳定性、安全性与可靠性版本：管理员清单、本地 API 会话认证、AI 批次保存/继续、
长期画像校验、YouTube 生命周期修复、三语使用说明与完整备份恢复。

| 项目 | 值 |
| --- | --- |
| Release | `LiveMemory v0.13.2 RC0` |
| Release ID / URL | `445425123` · https://github.com/zgrg29/LiveMemory/releases/tag/v0.13.2-rc.0 |
| 状态 | 已发布（`published_at 2026-11-14T16:22:25Z`）；Release 正文标注为 RC0 预发布 |
| Tag / 构建提交 | `v0.13.2-rc.0`（lightweight tag）→ `f14a932ad5220de46e3204bc22821b6dd15bc698`（`docs: prepare RC0 GitHub release materials`）；EXE 的 `build-info.commit` 为 `cb286241fe5a4b3322455d661218bb0a14044983`（`fix: restore administrator manifest for the Windows EXE`） |
| 发布包 | `LiveMemory-v0.13.2-rc.0-windows-x64.zip`，35,724,481 B，SHA-256 `8aa08f0e1e908e80880b578b8cf6d6eb24f560f968d338824ff5684bf5598a2f` |
| 包内 EXE | 96,733,184 B；Build ID `e438e74803cb`；SHA-256 `0cf672438a4723589f4164316e98965a6ff549a132deb30a243638a3f62531c8` |
| 包内其他文件 | `README.md` 48,321 B；`LICENSE` 1,063 B；`RELEASE_NOTES.md` 10,875 B |
| `SHA256SUMS.txt` | 314 B；SHA-256 `03eb1a791304251f18ebaa47d0c8120e7abc2bda3da1190a07049ba59da56c9f` |
| Manifest | `requireAdministrator`（构建断言 + 注入后复读） |
| 自动化 | **828 passed / 0 failed / 0 skipped**（212,358 ms） |
| EXE 回归 | `verify-exe` 10/10、`verify-help-exe` 14/14、`verify-p0-5-exe` 12/12、`verify-p0-2-exe` 13/13、`verify-ai-token-exe` 16/16 |

> **历史说明**：`docs/RELEASE.md` 的早期版本曾把 RC0 写成“未发布”，那是发布准备阶段的记录；
> 实际上该 Tag 与 GitHub Release 已于 2026-11-14 发布。本文件以 GitHub 发布事实为准。
> Release 正文将它标为预发布，但 GitHub API 的 `prerelease` 字段为 `false`；两种记录同时保留，
> 不修改历史 Release。

**未验证 / 已知限制**：真实 Windows 双击与 UAC 点击待人工确认；干净 Windows 环境未验收；
真实礼物/扫码等事件未覆盖；界面三语。

**相关记录**：`docs/release/notes/v0.13.2-rc.0.md`、`docs/STATUS.md` §0.32。
