# 架构（ARCHITECTURE）

```mermaid
flowchart LR
  UI[本机浏览器] --> HTTP[环回认证与路由]
  Chat[平台聊天适配器] --> Sessions[独立场次]
  Sessions --> Ingest[EventIngest]
  Ingest --> DB[(SQLite)]
  HTTP --> Read[历史和统计]
  Read --> DB
  HTTP --> Prepare[YouTube 归档探测与下载]
  Prepare --> Track[原文字幕]
  Prepare --> Wave[独立音轨与 PCM]
  Wave --> ASR[本机 Whisper]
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

启动与打包见 [Windows 运行](WINDOWS_RUNTIME.md)。[隐私](PRIVACY_SECURITY.md)、[备份协议](BACKUP_FORMAT.md) 与 [平台接入](PLATFORM_INTEGRATIONS.md) 分别维护各自边界。此前架构见 [存档](archive/ARCHITECTURE-through-0.21.4.md)。
