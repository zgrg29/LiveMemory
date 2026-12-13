# LiveMemory v0.21.0 Windows 下载拦截与发布安全审计

审计日期为 2026-12-11（北京时间）。范围包含正式发布文件、用户确认可正常启动的 dev.10、可得的旧版原始资产、发布源代码、本机构建残留及下载安全记录。

**2026-12-11 修复阶段补证。** Defender 事件 1116/1117 将 11:40:34 的 GitHub 下载样本归为 `Trojan:Win32/Sabsik.FL.A!ml`（ID 2147780195、严重、特洛伊木马、快速路径、下载和附件），随后隔离成功。引擎 1.1.26110.6，安全智能 1.465.34.0。11:39 至 11:42 还有对 `dist/LiveMemory.exe` 的同名本地系统检测和成功隔离。事件未提供 EXE SHA-256。检测来源已查明，命中特征、感染或误报归因仍待厂商复核。另已从 GitHub 获取 v0.20.0 原件，SHA-256 符合历史记录，Authenticode 为未签名。

## 1. 结论与分发决定

**实测确认 Chrome 对正式版的下载记录了 `FILE_VIRUS_INFECTED`。目前没有取得引擎的威胁名称或原始判定，也没有证据定性为感染或误报。** 用户提供的关键对照 `LiveMemory-0.21.0-dev.10-7d72a15.exe` 与正式版具有相同的原生代码段、管理员 Manifest、未签名状态、文件大小及语音组件。两个版本的程序源码仅有版本字符串变化。优先调查正式 EXE 完整文件的检测结果，以及浏览器下载和本地启动之间的安全检查差异。

建议**暂缓推广和推荐新用户安装 v0.21.0**，保留当前 Release 原件及哈希供取证，并在获得授权后发布简短说明。当前证据不足以要求撤回资产、停止正在运行的实例或把开发版作为替代下载。若引擎确认恶意，或取证发现未经授权的变更、持久化、凭据访问或数据外传，应立即升级为安全事件，暂停下载，建议隔离受影响主机并保留证据。回退前需确认数据库兼容性，Schema 18 应通过升级前备份恢复到独立目录验证。

## 2. 实际安全记录

| 检查 | 结果 | 证据等级 |
| --- | --- | --- |
| Chrome 下载 | 默认配置的 `History` SQLite 持久记录 ID 64，2026-12-11 11:39:58 CST。URL 为正式版 GitHub 直链，目标为用户下载目录下的 `LiveMemory.exe`，查询时目标文件不存在。`state=4`（中断）、`interrupt_reason=7`（`FILE_VIRUS_INFECTED`）、`danger_type=0`、`received_bytes=0`、`total_bytes=162105344`，哈希空白，无完成时间。 | 实测确认下载被中断。浏览器记录缺少样本哈希，字节计数无法确定扫描前实际收到了多少数据。 |
| Windows Defender | Operational 日志枚举及事件查询、`Get-MpComputerStatus`、`Get-MpThreatDetection` 返回未授权。 | 无法核对保护历史、事件 1116/1117、引擎、定义版本、威胁 ID、名称及处置。 |
| SmartScreen 和其他本地保护 | SmartScreen 与 Code Integrity 日志查询受限，`SecurityCenter2` CIM 无法访问。 | 无法确认信誉拦截、其他安全产品及启动拦截的归属。 |
| 处置与触发对象 | Chrome 记录关联正式版外层下载目标。用户另报告启动时拦截，未取得对应防护事件或文件路径。 | 无法确定隔离、删除、拦截前未落盘，或扫描引擎是否命中内嵌内容。 |
| VirusTotal | 按正式文件公开哈希查询报告页面，未能得到可核实的检测结果。 | 无厂商命中数、历史扫描或可核实标签。 |

`FILE_VIRUS_INFECTED` 是下载中断原因，Chromium 的 Windows 附件服务路径可以把杀毒产品上报的感染转换成此类结果。该记录没有 Safe Browsing 的异常下载分类证据，也不能独自确认 Defender、某家第三方引擎、PUA、机器学习、启发式或具体恶意家族。下载时间可用于关联保护历史。同一用户对开发版的正常启动观察与本条下载中断记录属于不同测试条件。浏览器记录以只读、不可变模式查询，范围只含 LiveMemory 的 GitHub 下载，未读取未合并的 WAL 内容。 [Chromium 中断枚举](https://chromium.googlesource.com/chromium/src/%2B/64.0.3282.104/content/public/browser/download_interrupt_reason_values.h) · [Windows 附件服务源代码](https://chromium.googlesource.com/chromium/src/%2B/HEAD/components/services/quarantine/quarantine_win.cc) · [Chrome 下载保护](https://support.google.com/chrome/answer/6261569) · [正式版公开下载地址](https://github.com/zgrg29/LiveMemory/releases/download/v0.21.0/LiveMemory.exe)

## 3. 版本及原始 EXE 对照

| 版本 | 构建 | 大小及 SHA-256 | Manifest、签名及本轮检测 |
| --- | --- | --- | --- |
| v0.20.0，最后一个 v0.20 正式 Tag | `bb32cd96c78cb7c13b1a541b644b96aec5250ffd`，`da6631fbf3dd` | 99,897,344 B，`43b16d6462aa3d1fe703d343aa27a17074c08c0bae603cc1c38e382907784b77`，发布记录值 | 历史验收为 `requireAdministrator`，构建源码移除基底签名。本地常规发布目录、构建及调查目录未找到原件，GitHub 下载端点 DNS 不通，PE、签名与同条件扫描待实测。此前正常使用来自用户观察。 |
| v0.21.0-dev.10，用户指定原件 | `7d72a155b840d650915bf915f08214d279092a77`，`47d9f31a08d9` | 162,105,344 B，`8e34dd4085b2bfac737e9af14da0b151f6f960d26b776f169f5f414757884fce`，实测 | `requireAdministrator`、`uiAccess=false`、`NotSigned`。用户确认能正常启动。本轮做静态检查，缺少相同下载来源、时间、引擎及定义版本的扫描。 |
| v0.21.0 正式原件 | `a692b1c2d2d69b8d3f300781f392734d630ff2e3`，`679b40d6e74e` | 162,105,344 B，`b4125f51e975615504f8a2d73fc032add3871fd2a5415f71e9510c4142c0cc49`，实测与发布记录一致 | `requireAdministrator`、`uiAccess=false`、`NotSigned`。Chrome 确认正式下载中断。未执行样本。 |
| v0.19.5 原始发布下载，补充对照 | `c765b677653fd0be43dddc1d4198d2c86c0e7ded`，`a0b6ec79c6a3` | 99,858,944 B，`607620a1467c2ccd8ae161994e01d35e848e445c745acf23e3eebb4695e5c83e`，实测与历史一致 | `.release-0195/build/downloaded-0195/LiveMemory.exe`。`requireAdministrator`、证书表为空，无嵌入语音资产。未执行样本。 |

正式版较 v0.20.0 发布记录大 62,208,000 字节（62.27%）。正式版与 dev.10 均为 x64 PE32+、控制台子系统、证书表为空，工作区样本均只有默认 `:$DATA` 流。没有 `Zone.Identifier` 只描述工作区这两份文件。Chrome 中断的下载没有可复核的文件流或最终哈希，无法把工作区样本的来源标记外推至下载副本。历史记录载明正式发布时重新下载的文件与 SHA-256 一致，当时的验证不覆盖今天的浏览器结果。 [本仓库发布记录](../RELEASE_HISTORY.md) · [既有验收记录](../TEST_PLAN.md)

正式版 `.rsrc` 为 68,378,624 B，`NODE_SEA_BLOB` 为 68,236,564 B，SHA-256 为 `41652341bc7c48e310c4c79bc6eaa313fcbf17cb62d27690ff41b9a92e251d84`，与本机 `build/sea.blob` 逐字节一致。v0.19.5 的 `.rsrc` 为 6,132,224 B，SEA blob 为 5,989,879 B。两者 PE 各有十个节，均无文件尾 overlay。正式版、dev.10 和 v0.19.5 的文件偏移 `[1024, 93724672)` 完全相同，覆盖所有非资源节，排除了该范围内新增或置换的原生代码。三个样本共享相同的 SEA bootstrap 声明哈希，正式与 dev.10 同时有相同的资产键集合。比较两个嵌入清单，仅 `src/shared/app-info.mjs` 和生成的 `build-info.json` 哈希不同。Git 对照还列出 `package.json` 的版本号和发布文档变更，`package.json` 不在 SEA 清单中。

## 4. 源码、构建与第三方组件差异

`v0.20.0..v0.21.0` 涉及 110 文件、6,247 行新增和 301 行删除。主要是 YouTube 归档字幕、本机识别、语音与弹幕报告、缓存和数据库迁移、翻译及用量。启动器、平台共享 Credential Manager 目录及 `.github` 没有 Tag 间差异。现有本地 API 仍使用环回绑定和会话认证。新增路径经授权操作访问 YouTube 归档及字幕，音频下载限定音轨、格式和体积，字幕下载校验主机、路径、视频 ID 与语言，并拒绝重定向。查阅的新增功能和构建入口未见新增系统服务、计划任务、注册表持久化或检查更新后自动运行安装程序的逻辑。未做运行时网络、注册表或进程追踪。

| 组件 | 两个正式 Tag 间变化 | 独立检查 |
| --- | --- | --- |
| Node SEA / postject | 构建沿用 `process.execPath`、SEA 与 `postject 1.0.0-alpha.6`，同样关闭 snapshot、code cache，修补 Manifest、移除 Node 原证书再注入。 | 正式与 dev.10 及 v0.19.5 共享同一原生节。样本含 `v24.22.3` 字符串，本机 Node 也报告该版本。缓存 tarball 实测符合代码固定 SHA-256，未独立验证当时的 Node 下载原件及构建镜像。 |
| whisper.cpp v1.8.3 | 新增 Windows x64 CPU `whisper-cli.exe`、四个 DLL 与 `base-q5_1` 模型。官方归档和模型修订有记录，构建用 `LIVEMEMORY_WHISPER_ASSETS` 启用六文件固定哈希白名单。 | 两个 v0.21 样本逐项读取载荷并重算 SHA-256，均与源码固定值一致。官方归档未独立重新下载比对。上游 GitHub 未列公开安全公告，依赖本身和解析面仍需评估。 |
| yt-dlp 2026.10.26 | 新增可选的同目录 `yt-dlp.exe`。两个 v0.21 文件的 SEA 均无该 EXE，正式 Release 只列主 EXE 和校验清单。 | 本地文件 23,575,744 B、`NotSigned`，SHA-256 为 `f5389d3698ecde4ef06f4e6b1ce0294fe9ac1396228c8990b8d3416d6d177a7d`，符合项目固定值及上游发布资产摘要。未执行，不推断其 Python 或 PyInstaller bootloader 的精确版本。 |
| FFmpeg / Python | 无新增 LiveMemory 运行时 npm 依赖、Python 环境、FFmpeg 或 ffprobe 打包项。在线音频路径调用原生 downloader，`--fixup never`。 | FFmpeg 不在内嵌资产清单。yt-dlp 单文件内部 Python、bootloader 及 DLL 的逐项版本与公告匹配仍未完成。 |

两个 v0.21 原件共同的语音载荷如下，摘要为直接从 SEA 数据重算的结果。 [whisper.cpp 发行版](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.3) · [模型固定修订](https://huggingface.co/ggerganov/whisper.cpp/tree/5359861c739e955e79d9a303bcbc70fb988958b1) · [whisper.cpp 安全公告](https://github.com/ggml-org/whisper.cpp/security/advisories) · [yt-dlp 官方资产](https://github.com/yt-dlp/yt-dlp/releases/expanded_assets/2026.10.26) · [yt-dlp 安全公告](https://github.com/yt-dlp/yt-dlp/security/advisories)

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `ggml-base-q5_1.bin` | 59,707,625 | `422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898` |
| `ggml-base.dll` | 536,064 | `61c9c57f49f380896ed54ed3f71735e10a2d986f482c2b0a55e72b47f731b193` |
| `ggml-cpu.dll` | 683,008 | `eb2f1d023e51c40b27463b5ab165600eb48cb60323740f400b1b62e1c8706c56` |
| `ggml.dll` | 67,584 | `bcfeaf6e5b59c315fc36e290715aa7a84b22461e968543c13dfcf57df7b1b81d` |
| `whisper-cli.exe` | 480,768 | `0ff971e410240a0b97117432d771245698f376e06105c011959d2bfc4bb23311` |
| `whisper.dll` | 483,840 | `4037a6567fbb08fc7efda18e4d128a95df9c31ba171af20439d1a93b785d007e` |

启动时，既有 SEA bootstrap 将资源从 EXE 提取到数据目录下并校验。语音任务再将经哈希校验的原生组件写入随机工作目录并通过 `execFile` 调用，清理工作文件。归档任务也先校验伴随文件再复制执行，禁用外部插件、配置、远程组件和 JS 运行时，限制传给子进程的环境。Windows 子进程通常继承启动进程的权限。缓存目录 ACL、重解析点、校验到启动之间的替换窗口及原生 DLL 解析是加固重点，本轮没有证明存在可利用的替换路径。

## 5. 供应链与真实安全问题

- **已实测**。开工时 Git 工作树为空，`HEAD` 与本地 `origin/main` 均为 `3987c6077dd06912fc8e8198f6e207597a326e7a`。本地 Tag 解引用及正式 EXE 内的构建元数据匹配 `a692b1c2d2d69b8d3f300781f392734d630ff2e3`。`git fsck --no-reflogs --connectivity-only` 成功，报告有无引用对象。两次 `git ls-remote` 因 DNS 失败，浏览端也无法读取本项目 Release 与 API，因此本轮没有独立核对当前远端。
- **已实测**。对正式 EXE 清单中的 284 项按序列化的资产内容重新计算 SHA-256，全部匹配嵌入清单。所有 `src/` 文件与本地正式 Tag 一致（统一换行后比较），第三方声明亦匹配。清单由 `src/`、六个固定语音文件、第三方声明和 `build-info.json` 组成。清单与已核对资源内未发现意外打包的私人数据库、配置或凭据。该检查没有覆盖历史构建主机或已审计边界之外的全部原生行为。
- **有证据支持的独立安全缺口**。样本版本证据指向 Node `24.22.3`，发布于正式构建前的上游 12 月 9 日安全公告列出 `24.24.0` 修复，包括 HTTP/2、TLS 以及 llhttp、OpenSSL、Undici 和 zstd 依赖更新。正式版与 dev.10、v0.19.5 共享原生代码区。项目环回服务器使用 `node:http`，公告所列特定 HTTP/2 或双向 TLS 服务场景未在该入口发现。其余依赖的具体可达性待审计，尚无被利用迹象或与 Chrome 拦截相关的证据。 [Node 24.22.3 发布说明](https://nodejs.org/en/blog/release/v24.22.3) · [Node 12 月安全公告](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)
- **有证据支持的构建控制缺口**。打包取当前 `process.execPath`，仓库没有在该脚本将 Node Windows 原件哈希固定到发布版本，也未为已验证的 postject 压缩包使用独立空白构建目录。现有 SEA 缓存与正式载荷一致，未发现此次缓存错用的实证。官方组件签名链、编译器版本、主机基线和完整 SBOM 尚未补齐。
- **既有测试的证据边界**。发布记录的 1,425 项通过与十语 CLI 10/10 是历史功能结果。11/11 隔离运行检查使用 `asInvoker` 功能副本，发布原始字节的交互 UAC、SmartScreen 和干净 Windows 尚未覆盖。 [测试计划](../TEST_PLAN.md)

## 6. 原因排序与下一阶段对照

| 优先级 | 原因 | 当前可信度与判别证据 |
| --- | --- | --- |
| P0 | Windows 下载安全检查或端点防护针对正式外层下载 | **有证据支持，高优先**。Chrome 明确记录感染类中断。关联 Defender 或第三方日志以取得具体资源路径、引擎和判定。 |
| P0 | 外层文件静态特征、启发式、ML 或实际恶意特征 | **有证据支持其可能性，具体类别未确认**。本地启动成功的 dev.10 与正式发行哈希不同。两者应在固定定义条件下盲测；厂商复核和上游来源可区分分类。 |
| P1 | 文件信誉或 SmartScreen 独立参与 | **可能，单独解释该条记录的证据弱**。未签名及不同哈希使信誉可不同，已取得的 Chrome 中断码具体指向感染类别。启动侧仍可能另有信誉拦截。 |
| P1 | 引擎、病毒定义、云判定或多因素共同导致 | **待验证**。没有前后引擎快照。开发 EXE 与正式下载的路径、时间和评估阶段有别。 |
| P1 | Whisper 或封装形态参与静态判定 | **相对 v0.20 有可解释的新增内容，相对 dev.10 的单因素解释较弱**。两个 v0.21 样本的所有语音组件逐项同哈希。应由厂商确认是否命中内层组件。 |
| P2 | yt-dlp、FFmpeg 或运行期新行为引起下载拦截 | **该下载事件的直接解释较弱**。yt-dlp 是外置组件，FFmpeg 无打包项，浏览记录发生于下载。启动及语音任务阶段仍可单独验证。 |
| P2 | 供应链污染、构建错误、源码新增恶意行为 | **目前证据较弱，仍需补完验证**。正式源文件可核对，原生节与旧版及 dev.10 相同，内嵌语音与固定摘要一致。上游独立验签、干净构建和动态行为仍有空缺。 |

下一阶段优先在原机 Windows 安全中心或有权读取的账户中导出 2026-12-11 11:39:58 CST 前后及用户所见启动告警的记录。最小证据字段包括告警原文、产品、威胁名和 ID、资源路径（可遮蔽用户名）、触发进程、处置、时间、引擎与定义版本。另需用户补充手头原 v0.20.0 EXE 的位置（如有），先核对历史哈希。

获取样本后，用干净 Windows 快照分开对照下载、静态扫描、首次提取和启动。记录系统、Chrome、引擎、定义、云判定时间及文件来源。样本使用 v0.20 原件、正式 v0.21.0、指定 dev.10、独立复现构建及官方组件，扫描使用可丢弃副本以保留证据，保持系统保护开启。完成上游校验和静态检查后，再在无密钥、无真实数据库、无共享写目录的独立环境记录进程树、文件、注册表和网络流量，依次验证空载、已知字幕和本机转录。此次环境缺少可用的隔离运行验证及安全日志访问，未安排执行样本、强制扫描或构建替代产物。尚没有同引擎同定义的结果可比较。

## 7. 修复、厂商复核与长期发布

1. **建议准备 v0.21.1，等用户确认后实施。** 可明确交付的修复是升级到上游已修复且经验证的 24.x LTS，固定 Windows 基底及所有构建输入，使用空白目录重建并通关原始 `requireAdministrator` EXE 的隔离复测。保留当前功能，重点复验语音、归档、旧库迁移和本地认证。新产物是否解决报毒要由厂商复查和同条件对照确认。若厂商只撤销现有哈希的误检，现有资产的下载恢复可单独验证。
2. **现在适合准备检测复核证据，定性误报仍需补证。** 若对应 Windows 安全事件证实 Microsoft 产品判定，使用 Microsoft Security Intelligence，按产品提交检测名称、哈希、下载地址及两个 v0.21 对照。第三方产品则通过其官方支持提交对应检测。若明确是 Chrome Safe Browsing 显示危险下载，走 Chrome 警告提供的复核或安全检查入口。若是站点级告警，才由具备站点所有权的一方走 Google 的站点复核。提交任何文件前应先获授权。本轮没有上传。 [Microsoft 文件复核](https://www.microsoft.com/en-us/wdsi/filesubmission) · [SmartScreen 开发者信誉说明](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation) · [Chrome 下载安全检查](https://support.google.com/chrome/answer/6261569)
3. **免费方案优先做可验证发布。** 在干净 CI 中以固定 Tag、签名验证后的 Node 下载、已核实的 Whisper 原档和模型、固定 postject 构建。为每次发布保存组件版本、原档与内嵌文件哈希、SBOM、工具链版本和复现说明，发布前验证原始发行字节和真实 Chrome 下载。公开仓库可评估 GitHub Actions artifact attestations，用签名证明构建来源。Authenticode 是独立的 Windows 发布者身份机制，可以另行评估可用的开源签名渠道或付费证书，签名也不保证新文件不会收到告警。 [GitHub 构建证明](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations) · [Windows 下载信誉机制](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)

本轮只交付审计报告。正式实例、生产数据库、正式 EXE 与系统防护设置未操作，未发起 AI API 请求、未购买服务、未上传样本，未修改代码、提交或变更远程发布。
