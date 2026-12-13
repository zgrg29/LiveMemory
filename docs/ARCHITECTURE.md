# 架构（ARCHITECTURE）

```mermaid
flowchart LR
  UI[本机浏览器] --> HTTP[环回认证与路由]
  Chat[平台聊天适配器] --> Sessions[独立场次]
  Sessions --> Ingest[EventIngest]
  Ingest --> DB[(SQLite)]
  HTTP --> Read[历史和统计]
  Read --> DB
  HTTP --> Registry[按场次选择媒体适配器]
  Registry --> Prepare[YouTube 归档探测与下载]
  Prepare --> Track[原文字幕]
  Prepare --> Wave[独立音轨与 PCM]
  Wave --> ASR[本机 Whisper]
  Registry -. 录像链接 .-> View
  ASR --> Track
  Track --> Speech[语音证据与分层分析]
  DB --> ChatReport[弹幕报告]
  Speech --> Fusion[来源知识与报告修订]
  ChatReport --> Fusion
  Fusion --> DB
  Speech --> Provider[用户配置的文本 AI Provider]
  ChatReport --> Provider
  DB --> View[三视角与阅读译文]
```

聊天通过 EventIngest 做去重、身份、金额与计数。语音准备独立于直播采集，在已记录场次主动发起。浏览器把独立音轨规范化为 WAV，服务端分段识别 PCM，按场缓存。播放器时间与弹幕原始时钟保留，验证过的连续锚仅用于估算投影。

报告处理以保存的字幕 cue 和弹幕结果为依据。语音与长期观众画像任务独立，融合校验通过才切换修订。参见 [AI 契约](AI_CONTRACT.md)、[数据模型](DATA_MODEL.md)、[语音指南](guide/YOUTUBE_TRANSCRIPTS.md)。

## 媒体适配边界

- [SessionMedia](../src/transcripts/media.mjs) 从真实内部场次解析可选能力。描述包含不可互换的 `sessionId`、`platform`、`roomId`，适配器可声明独立 `broadcastId`、`archiveId` 和字幕／音轨能力。YouTube 的三种平台标识源于同一个 Video ID；其它平台不得把常驻房号当做独立直播。
- [YouTube 媒体适配器](../src/transcripts/youtube-media.mjs) 验证标识，封装归档探测、转移、下载、取消和录像跳转。归档元数据与 m4a 文件仍由原实现生成。生产只有这一项注册。传输状态与清理归平台，本机 WAV 和 AI 各自保留单任务资源限制。
- Schema 18 用内部场次键隔离轨道、音频缓存、识别分段、观察和报告。YouTube 同一归档的短期探测可重用，每场独立保存观察和媒体处理结果。音频语言、轨道来源及内容摘要沿用旧结构；以后若支持同场多媒体资产，再为持久来源身份和媒体时钟设计字段。
- 通用时间投影处理相对时间、原始聊天时间和经验证的连续锚。只有适配器返回可用录像页面时，证据位置才有跳转链接。原生 YouTube 字幕保留跳转，本地字幕和 Whisper 使用相对时钟。译文仍在阅读层。
- 浏览器取会话能力决定是否开放媒体控制，HTTP 仍执行认证、真实场次校验及平台访问规则。合成来源从同一 API 走字幕导入、识别、语音和融合。准备失败独立于聊天采集。

启动与打包见 [Windows 运行](WINDOWS_RUNTIME.md)。[隐私](PRIVACY_SECURITY.md)、[备份协议](BACKUP_FORMAT.md) 与 [平台接入](PLATFORM_INTEGRATIONS.md) 分别维护各自边界。此前架构见 [存档](archive/ARCHITECTURE-through-0.21.4.md)。
