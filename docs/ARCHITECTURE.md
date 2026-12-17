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

## 历史原文检索与本机 API

历史页默认调用 `GET /api/history/search` 找场次。标题在两端做 NFKC、统一小写和空白归一化。六个正式平台来自 [平台注册表](../src/shared/platforms.mjs) 的 available 能力，浏览器从 bootstrap 读取。历史页不展示快手预览及内部 mock 选项。旧 `GET /api/events` 的 beforeId 在本场解析成 (occurred_at, id) 排序键，后续页可回传首页的 maxId 排除新写入。

### POST /api/search/content

需本机认证，沿用 Origin、Host 和维护门禁。只读 JSON 请求最多 8 KiB，响应禁止缓存。关键词不进入地址栏。例子中的 ID 仅作说明。

```json
{"term":"夏祭","source":"all","platform":"youtube","includeArchived":false,"limit":30}
```

| 请求字段 | 语义 |
| --- | --- |
| term | 最多 120 个 UTF-16 单元。跨场必填。单场留空表示通读 |
| source | all 全部，chat 含付费文本的聊天，paid 仅付费或会员等互动文本，speech 为 Whisper，subtitles 为其它已存字幕 |
| platform、broadcaster、broadcasterId | 跨场限定平台、主播名称或 ID 子串、精确内部主播 ID。不会合并同名身份 |
| from、to、includeArchived | 跨场按 started_at 闭区间，毫秒。客户端取本地起止日边界。默认排除归档、模拟和正在录制的场次 |
| sessionId | 限制在一场，直接按场次键读取，可查看归档场次。上下文须同时指定此键 |
| anchor、direction | 传 {"eventId":12} 或 {"trackId":3,"seq":5}。around 取前 6 条、目标、后 12 条。before 或 after 取相邻最多 30 条，不含边界。上下文不按关键词过滤 |
| limit、cursor | 一页 1–50 条，默认 30。保持筛选条件并回传 next，first 可再读当前页。上下文不使用搜索游标 |
| tabId、sequence | 浏览器当前页面随机标识和递增序号。丢弃迟到的请求，只在内存保留最近 32 个页面序号 |

响应 groups 按场次分组，session 包含平台、标题、主播与记录开始时间，lines 保留原文、来源和原始 UTF-16 半开高亮区间 ranges。聊天含 eventId、time、可用的 viewer，字幕含 trackId、seq、startMs、endMs、origin 和 language。跨段命中还携带 continuation。下一页 next 为空表示已遍历，无全库命中计数。单场 coverage 由实际正文、清理标记、轨道、识别进度推导。上下文用 earlier、later 继续，missing 标识位置不可读。incomplete 表示跳过异常轨道。非法参数返回 400，失效游标或被取代的查询返回 409，维护期间返回 503。

### 执行与一致性

[调度器](../src/server/content-search.mjs) 每个运行实例同时运行一个重查询。浏览器主动取消、页面退出、另一次检索或维护时终止旧 Worker。新请求等待旧线程退出。每页独立打开当前数据库只读连接，按 64 场、768 行消息或单个轨道处理，避免跨页持有事务。长轨道单次 JSON 解析的开销取决于该轨大小。主线程按返回条目复查场次、归档、原文与保留窗口。

[读模型](../src/analytics/search/content.mjs) 按 (started_at, id) 降序，再按聊天 (occurred_at, id) 升序、字幕轨道 ID 降序和原分段序号升序。分页限制初次查询时的场次 rowid、事件 ID、轨道 ID 上界。游标绑定筛选、保留配置和运行实例，归档、删除和维护后失效。结果以当前仍可读的行优先，跨页不锁定整库快照。新结束的场次和新写入内容建议重新搜索。

[子串匹配](../src/shared/search-text.mjs) 对候选与关键词应用相同规则，按字素映射回原文。不翻译、不去重音、不作简繁转换。字幕只拼同轨相邻两段，时间向前，间隔不超过 1,500 ms，允许最多 250 ms 重叠。直接连接段末与段首，不自动补字或空格。跨段命中归属起始段。聊天不拼接。搜索不经过报告、Provider、下载或语音识别链路。

## 媒体适配边界

- [SessionMedia](../src/transcripts/media.mjs) 从真实内部场次解析可选能力。描述包含不可互换的 `sessionId`、`platform`、`roomId`，适配器可声明独立 `broadcastId`、`archiveId` 和字幕／音轨能力。YouTube 的三种平台标识源于同一个 Video ID；其它平台不得把常驻房号当做独立直播。
- [YouTube 媒体适配器](../src/transcripts/youtube-media.mjs) 验证标识，封装归档探测、转移、下载、取消和录像跳转。归档元数据与 m4a 文件仍由原实现生成。生产只有这一项注册。传输状态与清理归平台，本机 WAV 和 AI 各自保留单任务资源限制。
- Schema 18 用内部场次键隔离轨道、音频缓存、识别分段、观察和报告。YouTube 同一归档的短期探测可重用，每场独立保存观察和媒体处理结果。音频语言、轨道来源及内容摘要沿用旧结构；以后若支持同场多媒体资产，再为持久来源身份和媒体时钟设计字段。
- 通用时间投影处理相对时间、原始聊天时间和经验证的连续锚。只有适配器返回可用录像页面时，证据位置才有跳转链接。原生 YouTube 字幕保留跳转，本地字幕和 Whisper 使用相对时钟。译文仍在阅读层。
- 浏览器取会话能力决定是否开放媒体控制，HTTP 仍执行认证、真实场次校验及平台访问规则。合成来源从同一 API 走字幕导入、识别、语音和融合。准备失败独立于聊天采集。

启动与打包见 [Windows 运行](WINDOWS_RUNTIME.md)。[隐私](PRIVACY_SECURITY.md)、[备份协议](BACKUP_FORMAT.md) 与 [平台接入](PLATFORM_INTEGRATIONS.md) 分别维护各自边界。此前架构见 [存档](archive/ARCHITECTURE-through-0.21.4.md)。
