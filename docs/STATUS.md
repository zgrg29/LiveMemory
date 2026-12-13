# 工程状态（STATUS）

## 0. 当前状态快照

核对日期 2026-12-13。D1 基线为 main 的 82b0143，源码 **0.21.4**，数据库 **Schema 18**。远端现场查询失败，下表为仓库保存的公开下载证据。

| 对象 | 版本 | 对应源码 | Build ID |
| --- | --- | --- | --- |
| 最近核验的正式 Latest | v0.21.0 | a692b1c | 679b40d6e74e |
| 最近核验的测试预发布 | v0.21.4-rc.1 | 3d24444 | d7f9f40c2a24 |
| 当前开发基线 | 0.21.4 | 82b0143 | 运行时代码与预发布一致 |

资产和校验值见 [发行历史](RELEASE_HISTORY.md)。候选增加固定归档组件按需下载与修复、静态 Whisper 和长场语音恢复。

- **正式聊天平台**为 Bilibili、YouTube、Twitch、抖音、TikTok（实验性协议）、Kick。快手为预览，未获书面许可，实时采集禁用。身份、礼物和未观测事件见 [平台协议](PLATFORM_INTEGRATIONS.md#0-当前平台状态)。
- **语音仅适用于已记录的 YouTube 直播归档回补**。复用获准原语字幕或使用独立音轨在本机 Whisper 转录。可读弹幕、语音、综合报告及其译文。正式 v0.21.0 在线获取需要同目录伴随组件，v0.21.4-rc.1 支持自动初始化。见 [语音指南](guide/YOUTUBE_TRANSCRIPTS.md)。
- **十种界面语言与十种独立 AI 输出语言**由同一语言注册表提供。本次文档检查每份字典 2,511 个键。任务语言固定，阅读译文按报告修订保存。
- **本机数据**保存于用户指定目录或默认用户数据目录。控制台仅监听环回并认证。用户自备 AI Key，存 Windows Credential Manager。主动分析或翻译时，本机请求所选文本 Provider。见 [隐私与安全](PRIVACY_SECURITY.md)。

### 验证与待办

v0.21.4-rc.1 已验获准归档字幕、独立音轨下载、缓存修复和短 WAV 本机转录。归档全量记录 1,611 通过、2 项 Bilibili 凭据夹具 ACL 失败、2 跳过。详见 [测试计划](TEST_PLAN.md)。干净 Windows 标准账户、公开候选 Chrome/Edge 下载、原件 UAC 和 SmartScreen 仍是 [发布门禁](RELEASE.md)。

后续见 [路线图](ROADMAP.md) 和 [最近交接](HANDOFF.md)。此前快照见 [历史记录](archive/STATUS-through-0.21.4.md)。
