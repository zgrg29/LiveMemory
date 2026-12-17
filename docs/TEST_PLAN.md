# 测试计划（TEST_PLAN）

当前构建与待验范围见 [工程状态](STATUS.md)。按版本和环境归档的历史自动化、真实样本及 Windows 证据见 [测试结果](verification/TEST_RESULTS-through-0.21.4.md)。

1. 在独立数据目录运行专项测试和全量 unit/integration（覆盖六平台）。记录提交、Node、环境、日期、通过/失败/跳过。在旧基线复现已存在的环境失败。
2. 运行 `node scripts/check-docs.mjs`，核对 README 三语含义、状态和本地链接。语言门禁使用注册表和字典。
3. 语音验收覆盖已结束场次、归档限制、字幕、音轨、正规 WAV、本机识别、分段复用、双来源及译文、旧库、删除、备份与环回权限。
4. 按 [发布流程](RELEASE.md) 验证 Manifest、来源、真实隔离启动、Whisper 和归档组件。公开下载和人工 Windows 使用实际发行字节，记录扫描及信誉。分别记录真实样本、Mock、本机功能副本和人工验证。

## 0.23.0-dev.1 历史原文检索

2026-12-16，Windows x64，Node 24.24.0，基于 190bfc3 的未提交工作树。单进程回归 1,624 通过、0 失败、2 跳过。补充请求序号和快速提交处理后，专项 83 通过，最终四进程回归 1,624 通过、0 失败、2 跳过，Chrome 开发版副本 100 项布局检查通过。详细环境、基线、并发读写、浏览器和 EXE 证据见[开发验收](verification/CONTENT_SEARCH_DEV_2026-12-16.md)。重现规模测试可运行 `node scripts/benchmark-content-search.mjs`，使用一次性合成数据目录。

## 0.22.0 发布前验收

- 2026-12-13，Windows x64 / Node 24.24.0。语音架构提交 `a63c98b` 的字幕、归档组件、时间轴和环回 API 专项 42/42。新增四项合成媒体合同集成测试全部通过，涵盖解析、权限、跨场隔离、PCM 缓存、双来源证据及 YouTube 原生回看。文本 Provider 用 Mock。
- 修改前未提交运行时代码时，`82b0143` 的 1,615 项单进程基线出现一项 YouTube 陈旧 continuation 定时断言失败。旧版本化验收中另有 Bilibili ACL 夹具环境失败。这些均保留原测试。
- `ef53c1b` 使用独立 Windows 临时目录和四路标准进程隔离，全量 1,617 通过、0 失败、2 跳过（共 1,619，176.08 秒）。两项跳过为真实 Windows Credential Manager 的显式启用用例。忙碌恢复追加断言后，该文件单独 11/11。
- Build `db5d56cc587c` 原件静态核验为 `requireAdministrator`。隔离功能副本启动 11/11、内置帮助与字典 14/14、备份恢复 13/13。初次启动验收因工具未显式隔离 Windows profile 未完成；显式设置临时 `LOCALAPPDATA` 和 TEMP 后通过。备份脚本使用候选的构建信息复验通过。
- 同一构建完成认证、本地字幕、Schema 17→18 升级备份、真实获准 YouTube 自动字幕（3,101 条）、删除缓存后的归档组件自动重建及独立音轨（34,514,915 字节）。移除已释放的 Whisper 程序后，内嵌程序处理获准短 WAV，识别出 2 条字幕。
- 构建使用固定哈希的 Node 24.24.0、postject、静态 Whisper 和模型。yt-dlp 2026.10.26 由原有机制校验并按需下载，未随主 EXE 分发。Whisper 模型由内置资产获取且校验固定摘要，产品未提供自定义模型输入。上游 1.9.5 修复了本地模型加载器问题，内置版本保留原基线。见 [Node 公告](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)、[yt-dlp 发布说明](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.10.26)、[Whisper 公告](https://github.com/advisories/GHSA-v488-xqq5-cf9f) 和 [随附许可](../THIRD_PARTY_NOTICES.md)。
- 早期候选原件的同哈希隔离复制件完成 Defender 按需扫描，未查到该路径的检测记录。引擎 1.1.26110.6，签名 1.465.72.0，实时保护开启。此结果只代表本机扫描。
- 十语字典每份 2,511 键，键集和占位符一致。真实布局矩阵首轮在页面就绪前采样，改为等待实际页面后，Chrome 和 Edge 均出现 DevTools 导航超时。布局矩阵保留为未完成。
- 此处实际归档与 ASR 用例不覆盖无字幕长场的完整自动回退。干净 Windows、公开候选的 Chrome/Edge 下载信誉、SmartScreen 和原件交互 UAC 仍是发布门禁。
- 最终源码构建提交 `fdc59fc` 用同样环境重跑 1,617 通过、0 失败、2 跳过（1,619 项，197.36 秒）。管理员版 Build ID `db5d56cc587c`，161,265,152 字节，SHA-256 `487d24cb0e9924382dcefd72dd90559bbcbf82fbeb09556f5102ba8211a162fc`。其同哈希隔离复制件的 Defender 按需扫描没有路径命中。自动化启动和归档复验的测试副本遇到 `spawn UNKNOWN`，原生错误与 Code Integrity 事件确认 Windows 应用程序控制策略拦截。原始交付文件保留管理员 Manifest。之前完成完整 EXE 验收的候选见 `dist/archive/release-v0.22.0-ef53c1b/`，两轮的运行时来源摘要相同。此后的 Git 变更只有文档。

### v0.22.0 用户人工验收与发布决定

2026-12-13，用户确认亲自打开并测试上段 SHA-256 对应的发行 EXE。现有功能正常，使用体验与之前版本一致，未发现语音架构解耦造成的功能退化。用户明确授权 v0.22.0 正式发布，并仅对此版本接受已记录的自动化副本拦截、干净 Windows UAC、公开下载信誉、SmartScreen、Chrome 和 Edge 完整布局矩阵未完成。各项原始结果保留，后续版本继续适用 [发布流程](RELEASE.md)。

发布后通过公开链接重新下载了 `LiveMemory.exe`、`SHA256SUMS.txt` 和 `build-provenance.json`，三件的大小与 SHA-256 和本地一致。记录见 [发行历史](RELEASE_HISTORY.md)。浏览器下载信誉与 SmartScreen 验证状态沿用上文。
