# 工程状态（STATUS）

## 0. 当前状态快照

核对日期 2026-12-17。**v0.22.0 已正式发布并设为 GitHub Latest**，数据库 **Schema 18**。

| 对象 | 版本 | 对应源码 | Build ID |
| --- | --- | --- | --- |
| 本地开发版 | v0.23.0-dev.1 | 190bfc3 + 未提交工作树 | 8fa976a29dbc |
| 当前正式 Latest | v0.22.0 | fdc59fc | db5d56cc587c |
| 最近一次测试预发布 | v0.21.4-rc.1 | 3d24444 | d7f9f40c2a24 |
| 上一个正式版 | v0.21.0 | a692b1c | 679b40d6e74e |

资产和校验值见 [发行历史](RELEASE_HISTORY.md)。v0.22.0 包含 v0.21.1–0.21.4 候选中已完成的修复，并将语音改为场次媒体能力驱动。生产仅注册 YouTube。合成 Bilibili 媒体只在测试注入，验证字幕、规范化 PCM、本地时钟、任务隔离和语音／融合报告。见 [架构](ARCHITECTURE.md)。

- **正式聊天平台**为 Bilibili、YouTube、Twitch、抖音、TikTok（实验性协议）、Kick。快手为预览，未获书面许可，实时采集禁用。身份、礼物和未观测事件见 [平台协议](PLATFORM_INTEGRATIONS.md#0-当前平台状态)。
- **语音仅适用于已记录的 YouTube 直播归档回补**。复用获准原语字幕或使用独立音轨在本机 Whisper 转录。可读弹幕、语音、综合报告及其译文。正式 v0.22.0 会按需下载、校验并修复固定版本的 yt-dlp。见 [语音指南](guide/YOUTUBE_TRANSCRIPTS.md)。
- **十种界面语言与十种独立 AI 输出语言**由同一语言注册表提供。开发版每份字典 2,547 个键。任务语言固定，阅读译文按报告修订保存。
- **本机数据**保存于用户指定目录或默认用户数据目录。控制台仅监听环回并认证。用户自备 AI Key，存 Windows Credential Manager。主动分析或翻译时，本机请求所选文本 Provider。见 [隐私与安全](PRIVACY_SECURITY.md)。

### 验证与待办

开发版已实现[历史内容检索](ARCHITECTURE.md#历史原文检索与本机-api)。可跨场查保留期内的本地聊天及已有字幕轨，在单场阅读和定位。沿用 Schema 18，未改保留策略。最终四进程全量 1,624 通过、0 失败、2 跳过，专项 83 通过。开发版隔离副本的十语 Chrome 检查通过，重复整页导航时的 SSE 连接积累在旧基线亦可复现。详见[验收记录](verification/CONTENT_SEARCH_DEV_2026-12-16.md)。已授权按 v0.23.0-dev.1 从提交构建预发布，等待跨机实测。

v0.22.0 用户亲自测试发行 EXE，报告现有功能正常且未发现功能退化。源码全量 1,617 通过、0 失败、2 跳过。发行资产三件均从 GitHub 公开链接重新下载，大小与 SHA-256 与本地一致。本机应用程序控制策略拦截自动化副本，干净 Windows UAC、浏览器下载信誉、SmartScreen 和 Chrome/Edge 完整布局矩阵仍待验证。用户仅为 v0.22.0 接受这些发布限制。见 [测试计划](TEST_PLAN.md) 和 [发行历史](RELEASE_HISTORY.md)。

后续见 [路线图](ROADMAP.md) 和 [最近交接](HANDOFF.md)。此前快照见 [历史记录](archive/STATUS-through-0.21.4.md)。
