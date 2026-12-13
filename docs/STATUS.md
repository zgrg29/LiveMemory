# 工程状态（STATUS）

## 0. 当前状态快照

核对日期 2026-12-13。GitHub 公开接口已现场确认 Latest、测试预发布及 main 基线。当前源码为 **0.22.0 本地候选**，数据库 **Schema 18**。

| 对象 | 版本 | 对应源码 | Build ID |
| --- | --- | --- | --- |
| 当前正式 Latest | v0.21.0 | a692b1c | 679b40d6e74e |
| 当前测试预发布 | v0.21.4-rc.1 | 3d24444 | d7f9f40c2a24 |
| 当前本地候选 | 0.22.0 | 见本机构建来源清单 | 见随附 build-provenance.json |

资产和校验值见 [发行历史](RELEASE_HISTORY.md)。v0.22.0 候选包含 v0.21.2–0.21.4 的修复，并将语音改为场次媒体能力驱动。生产仅注册 YouTube。合成 Bilibili 媒体只在测试注入，验证字幕、规范化 PCM、本地时钟、任务隔离和语音／融合报告。见 [架构](ARCHITECTURE.md)。

- **正式聊天平台**为 Bilibili、YouTube、Twitch、抖音、TikTok（实验性协议）、Kick。快手为预览，未获书面许可，实时采集禁用。身份、礼物和未观测事件见 [平台协议](PLATFORM_INTEGRATIONS.md#0-当前平台状态)。
- **语音仅适用于已记录的 YouTube 直播归档回补**。复用获准原语字幕或使用独立音轨在本机 Whisper 转录。可读弹幕、语音、综合报告及其译文。正式 v0.21.0 在线获取需要同目录伴随组件，v0.21.4-rc.1 支持自动初始化。见 [语音指南](guide/YOUTUBE_TRANSCRIPTS.md)。
- **十种界面语言与十种独立 AI 输出语言**由同一语言注册表提供。本次文档检查每份字典 2,511 个键。任务语言固定，阅读译文按报告修订保存。
- **本机数据**保存于用户指定目录或默认用户数据目录。控制台仅监听环回并认证。用户自备 AI Key，存 Windows Credential Manager。主动分析或翻译时，本机请求所选文本 Provider。见 [隐私与安全](PRIVACY_SECURITY.md)。

### 验证与待办

0.22.0 候选源码全量 1,617 通过、0 失败、2 跳过。同一运行时的上一份候选已验真实归档字幕、独立音轨、组件修复、本机转录和备份恢复。当前 `dist/release-v0.22.0/` 来自 `fdc59fc`，Build `db5d56cc587c`。最终字节的测试副本被本机 Windows 应用程序控制策略拦截。全量、产物及检测结果见 [测试计划](TEST_PLAN.md)。当前保留候选，等待干净 Windows 标准账户、公开候选 Chrome/Edge 下载、原件 UAC 和 SmartScreen 门禁，见 [发布流程](RELEASE.md)。

后续见 [路线图](ROADMAP.md) 和 [最近交接](HANDOFF.md)。此前快照见 [历史记录](archive/STATUS-through-0.21.4.md)。
