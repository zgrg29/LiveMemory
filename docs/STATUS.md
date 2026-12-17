# 工程状态（STATUS）

## 0. 当前状态快照

核对日期 2026-12-17。**v0.23.0 已正式发布并设为 GitHub Latest**，数据库 **Schema 18**。

| 对象 | 版本 | 对应源码 | Build ID |
| --- | --- | --- | --- |
| 当前正式 Latest | v0.23.0 | 0b5a296 | 2b13bddfa487 |
| 最近一次测试预发布 | v0.23.0-dev.1 | eb61e95 | 4b3b2c6c08bb |
| 上一个正式版 | v0.22.0 | fdc59fc | db5d56cc587c |

资产和校验值见 [发行历史](RELEASE_HISTORY.md)。v0.22.0 包含 v0.21.1–0.21.4 候选中已完成的修复，并将语音改为场次媒体能力驱动。生产仅注册 YouTube。合成 Bilibili 媒体只在测试注入，验证字幕、规范化 PCM、本地时钟、任务隔离和语音／融合报告。见 [架构](ARCHITECTURE.md)。

- **正式聊天平台**为 Bilibili、YouTube、Twitch、抖音、TikTok（实验性协议）、Kick。快手为预览，未获书面许可，实时采集禁用。身份、礼物和未观测事件见 [平台协议](PLATFORM_INTEGRATIONS.md#0-当前平台状态)。
- **语音仅适用于已记录的 YouTube 直播归档回补**。复用获准原语字幕或使用独立音轨在本机 Whisper 转录。可读弹幕、语音、综合报告及其译文。程序会按需下载、校验并修复固定版本的 yt-dlp。见 [语音指南](guide/YOUTUBE_TRANSCRIPTS.md)。
- **十种界面语言与十种独立 AI 输出语言**由同一语言注册表提供。每份字典 2,547 个键。任务语言固定，阅读译文按报告修订保存。
- **本机数据**保存于用户指定目录或默认用户数据目录。控制台仅监听环回并认证。用户自备 AI Key，存 Windows Credential Manager。主动分析或翻译时，本机请求所选文本 Provider。见 [隐私与安全](PRIVACY_SECURITY.md)。

### 验证与待办

v0.23.0 已发布[历史内容检索](ARCHITECTURE.md#历史原文检索与本机-api)。跨场检索仍保留的聊天和字幕，支持单场阅读与定位。沿用 Schema 18 和原保留策略。用户已实际验收预发布版。正式版全量回归 1,624 通过、0 失败、2 跳过，隔离副本十语检索布局 200 项通过。三件资产均从公开链接下载并核对一致。详见[发行记录](RELEASE_HISTORY.md)和[开发验收](verification/CONTENT_SEARCH_DEV_2026-12-16.md)。

干净 Windows、原件 UAC、SmartScreen、Defender 和 Chrome/Edge 完整下载启动矩阵待验。反复整页刷新可能积累 SSE 连接。受管理目录禁止删除子文件时，旧版和本版的 Bilibili 本地登录文件清除都可能失败，需后续评估错误提示。

后续见 [路线图](ROADMAP.md) 和 [最近交接](HANDOFF.md)。此前快照见 [历史记录](archive/STATUS-through-0.21.4.md)。
