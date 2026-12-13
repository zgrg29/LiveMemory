# 直播音频、离线语音识别与联合分析 · S0 技术调研

> 2026-12-09：S0 的方案与原阶段表作为历史证据保留。当前顺序见 [路线图](../ROADMAP.md)，以 [S1.2 YouTube 归档回补](LIVE_AUDIO_S12.md) 为首发分支，实时录音暂缓。

调研日期 2026-12-08。基线 `f19291f`，v0.19.4，Schema 16。以下是候选设计和验证门禁。语音功能、平台采集、性能指标及发版均以后续实测为准。

## 1. 选型结论

先以 **whisper.cpp CPU CLI + 多语 base 量化模型**做 S1，对比同代同尺寸 faster-whisper CPU int8、small 与 VAD 开关。模型推荐须由中/日/英样本测量决定。GPU 留作可选后端，CPU 必须可用。媒体端以 **可选独立 FFmpeg/ffprobe**验证压缩音频 stream copy、分段与离线解码。优先选择源端独立音轨，混流最后评估。加速、音源、识别模型和 AI 服务各有独立能力检测。保留浏览器 GUI 和 SEA 主 EXE，无语音用户零附加下载。真实平台采集先过授权与技术门禁，S2 可用受控 HLS 完成媒体链验证，YouTube 的发布优先级由门禁决定。

| 候选 | 维护/能力证据 | 许可证、依赖及取舍 |
| --- | --- | --- |
| yt-dlp | 本次访问可见发布 2026.12.06。平台提取器与下载器分离，适合枚举实际直播格式。音频独立档位可直接选取，后处理提取音频可能重新编码。直播格式、回溯、分片失败行为因站点及协议而异。 | 源码 Unlicense。官方发布物捆绑不同依赖，项目明确区分 Windows PyInstaller 构建与其他构建条款。需审实际资产、FFmpeg、YouTube 的 JS runtime/EJS 及其资产来源。适合作为受控调研工具，暂缓成为默认运行时。[发布](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.06) · [发行构建依赖与许可](https://github.com/yt-dlp/yt-dlp#licensing) |
| Streamlink | 发布页可见 8.6.3。插件、HLS reader/worker 和输出分层，适合实时流。可选择站点返回的 audio-only 档位，HLS 有分片重试控制，跨重启续写和缺口账本仍由应用负责。 | BSD-2-Clause，Windows 独立发行仍含 Python 及依赖。适合 Twitch 对照；禁用更改广告/访问策略的选项，不把播放器插件当作授权证明。[发布](https://github.com/streamlink/streamlink/releases/tag/8.6.3) · [源码](https://github.com/streamlink/streamlink/tree/master/src/streamlink/stream) · [许可](https://github.com/streamlink/streamlink/blob/master/LICENSE) |
| FFmpeg | GitHub 镜像 12-07 有更新。segment muxer 显式跟踪分段起止/PTS，映射音轨和 stream copy 可避免重新编码。HTTP 重试和封装能力不能替代平台解析、续期及序列去重。 | 优先最小 LGPL 2.1+ 可替换构建，拒绝 GPL/nonfree 配置进入推荐发行清单。私有 URL、容器和协议须受管控。离线转换和 ffprobe结果均可作验收基准。[分段源码](https://github.com/FFmpeg/FFmpeg/blob/master/libavformat/segment.c) · [Stream copy](https://ffmpeg.org/ffmpeg.html#Streamcopy) · [许可](https://ffmpeg.org/legal.html) |
| whisper.cpp | 12-07 有推送。C/C++ CLI 提供进度、JSON/SRT/VTT、分段时间、独立 VAD 模型，可构建 Windows CPU 和可选 GPU 后端。需要验证 CLI 输出契约、整文件内存和长音频切块。 | MIT，优先 Windows 可选原生组件。以确定版本 CPU 包起步，逐项审查 DLL、量化权重和 VAD 模型。[CLI 源码](https://github.com/ggml-org/whisper.cpp/blob/master/examples/cli/cli.cpp) · [发布](https://github.com/ggml-org/whisper.cpp/releases) · [模型](https://github.com/ggml-org/whisper.cpp/tree/master/models) |
| faster-whisper | 11-25 有推送。源码包含分批、VAD 时间映射和段/词结构。适合 CPU int8 与 NVIDIA GPU 的速度/精度对照。 | MIT。Python、CTranslate2、PyAV/其 FFmpeg 构建、模型下载依赖及 GPU 的 CUDA/cuDNN 增加 Windows 运维面。开发对照可用，最终选型看测量。[转录源码](https://github.com/SYSTRAN/faster-whisper/blob/master/faster_whisper/transcribe.py) · [运行依赖](https://github.com/SYSTRAN/faster-whisper#requirements) |
| OpenAI Whisper | 8-31 有推送。原版滑窗转录适合用作参考，Python/PyTorch 与 FFmpeg 使终端分发重。 | 项目标明代码和模型 MIT。可选权重的具体转换版本仍独立审查。[转录源码](https://github.com/openai/whisper/blob/main/whisper/transcribe.py) · [许可与权重](https://github.com/openai/whisper#license) |
| Silero VAD | 可见 v6.3。语音活动检测适合离线去静音对照，对音乐、歌唱与游戏音效误检须单测。 | MIT；独立 ONNX/PyTorch 路径增加运行库。优先对照引擎已有集成及对应权重。[发布](https://github.com/snakers4/silero-vad/releases/tag/v6.3) |
| Buzz / Vibe | 可见 v1.4.5 / v3.4.0。文件转录、进度、模型操作及字幕导出可作 UX 参考。 | 两者 MIT。分别是 Python/Qt 和 Rust/Tauri 桌面项目，整包复用会引入第二套 GUI/构建链。仅在有具体需求时评估单个实现。[Buzz](https://github.com/chidiwilliams/buzz/releases/tag/v1.4.5) · [Vibe](https://github.com/thewh1teagle/vibe/releases/tag/v3.4.0) |
| Subtitle Edit | 12-07 有推送。字幕编辑、格式和时间校准参考，.NET 客户端。 | 主仓库 MIT，集成的引擎另审。SRT/VTT 以格式和边界测试为主，无需引入桌面编辑器。[源码](https://github.com/SubtitleEdit/subtitleedit) |
| Audiotext | 可见 v3.5.0。桌面转录产品与 FFmpeg 随包声明可供参考。 | MIT 主仓库，随包资产仍需单审。未做实现深审，无运行时选型价值证据。[源码](https://github.com/HenestrosaDev/audiotext) · [发布](https://github.com/HenestrosaDev/audiotext/releases/tag/v3.5.0) |
| Whisper Transcriber Suite | 可见 v2.5.1。多功能前端和独立引擎分发有参考价值，安装物依赖面大。 | 上游列出 GPL-3.0-or-later 的随包 FFmpeg，另列模型、Deno、yt-dlp 等各自条款。主应用及选中资产许可待逐文件锁定，此轮只作参考，未复制代码。[组件清单](https://github.com/Milomilo777/whisper-transcriber-suite) · [发布](https://github.com/Milomilo777/whisper-transcriber-suite/releases/tag/v2.5.1) |

维护证据是可见 push/发布快照，代码质量判断基于接口边界和源码路径，尚无候选二进制稳定性比较。锁定具体版本时为每个 EXE、DLL、权重和模型转换工具登记源码版本、下载来源、大小、SHA-256、许可和声明，在 `THIRD_PARTY_NOTICES.md` 更新实际采用项。FFmpeg 同时保留对应源码、构建参数与许可材料，发行前审查替换/重链接与源代码提供要求。禁止将源码 MIT/Unlicense 直接外推到发行物、GPU DLL 或所有模型。Windows 原生组件只选固定来源、固定完整性清单、受控绝对路径启动。可恢复下载以 ETag/长度检查、最终哈希、暂存后原子启用；网络失败、磁盘不足和哈希不符保留上一版。版本引用中的模型禁止删除，清理后可以重新按需下载。CPU 特性、GPU 后端和驱动以能力探测与实际短推理确认。

## 2. 平台音频可行性与证据

| 平台 | 可复用与上游证据 | 当前状态与最短验证 |
| --- | --- | --- |
| YouTube | `youtube/service.mjs` 与匿名客户端提供 videoId、liveUrl 和直播确认。yt-dlp 有直播格式处理，上游 PO Token 文档说明部分客户端/媒体请求的挑战和变动。播放器可见与录制授权分别判断。 | **NOT-OBSERVED，受限研究**。经平台许可的媒体来源，先确认直播与独立音轨，再测延迟和结束识别。若仅能通过登录、token 绕行、人机验证或不允许的自动下载，停止；以自有 RTMP/HLS 或本地 OBS 输出作为媒体链基准。[使用条款](https://www.youtube.com/t/terms) · [提取器](https://github.com/yt-dlp/yt-dlp/tree/master/yt_dlp/extractor/youtube) · [上游限制记录](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide) |
| Bilibili | `bilibili/service.mjs` / `api.mjs` 已解析标准 roomId、直播状态。yt-dlp 的 BiliLiveIE 单独处理直播与 HLS/HTTP 格式。普通视频的 DASH 音频不能作为直播证据。 | **NOT-OBSERVED，候选**。授权在播房间匿名读播放元数据，采短样本确认轨道和总入站字节，验证房间切换和签发过期。若只能下载混流，先评估流量与用户体验。[直播提取器](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/bilibili.py) |
| Twitch | `twitch/service.mjs` 与 link/client 模块提供频道和在播线索。Streamlink 插件实现 Twitch HLS 和 audio_only 相关路径，提供较强的源码可行性证据。 | **NOT-OBSERVED，优先并行预审**。授权频道实际枚举 audio_only，检查广告/中断处时间轴和短时重连；保留平台默认访问与广告策略。[插件源码](https://github.com/streamlink/streamlink/blob/master/src/streamlink/plugins/twitch.py) · [使用条款](https://www.twitch.tv/p/en/legal/terms-of-service/) |
| 抖音 | `douyin/service.mjs` / `client.mjs` 提供 webRid、roomId 和直播状态。已发布 webcast 聊天，源码中的登录与连接能力限于各原用途。yt-dlp 的普通抖音视频实现不证明直播音源可用。 | **NOT-OBSERVED，暂停于证据门禁**。先取得符合平台限制的直播播放路径，再查匿名性、媒体轨道、限流和默认画质；没有可合规评估的来源时保留未支持。[上游提取器](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/tiktok.py) |
| TikTok | `tiktok/service.mjs` 提供 uniqueId、roomId 与 liveUrl，聊天走匿名 webcast；上游 TikTokLiveIE 另处理实际直播 HLS/FLV 候选。 | **NOT-OBSERVED，暂停于政策和实测门禁**。现有 ttwid 边界不自动授权媒体下载或其他身份/签名机制。核对源端有无独立音轨、恢复行为和设备 cookie 依赖；遇拒绝停止。[直播提取器](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/tiktok.py) |

五个平台均无本轮实际取得的音频样本。Windows 执行环境未发现 ffmpeg、ffprobe、yt-dlp 或 whisper-cli，从该环境访问 GitHub API 出现 DNS 失败，上游证据由浏览工具获取。也未使用有明确录制许可的在播样本和识别语料。无法给出资源、识别准确率、音轨或平台可靠性实测；公开网页可浏览本身不授予录制权限。S2/S7 逐站记录许可依据、工具/构建 hash、区域与未登录条件、录制 UTC、实际轨道/编解码器、入/出字节、重连和缺口，去除签名 URL、Cookie 与直播文本。Kick 和快手媒体不在本轮验证范围。

## 3. 与现有仓库的结合和冲突

- **生命周期。** `src/platforms/shared/session-manager.mjs` 用 `sessionId` 管理独立录制。手动与自动监听共用 startPlatform 路径，`stopSession` 持久化结束后调用同步通知，服务入口启动时恢复中断，关闭时依次停分析、翻译和 Session。音频接在 server 编排层统一接收已建立的 Session、标准定位符和启用快照，避免每个平台在 resolve/chat 内启动进程；不得使用旧 `stopActive` 兼容入口。sidecar 启停必须有幂等状态、超时、取消令牌和启动/停止竞态保护。非阻塞通知与退出时有界 drain 分开，捕获所有拒绝，音频失败不能回传为弹幕失败。
- **何时识别。** 本地停止录制不表示平台已结束。自动任务只在音频已封存、已确认直播结束、且无其他直播录制中时运行。手动与批量识别亦需满足直播结束约束；若状态未知，待后续合法状态确认或用户明确确认。开始新直播与领取识别共享闸门，停止或暂停识别子进程并释放模型后方可进入采集，测量该延迟。单 worker、低优先级、可重入段级 checkpoint；暂停、取消、重新执行、部分完成和重启都持久化。恢复将孤儿 running 标 interrupted，重新执行只领未成功的段，用户发起的新识别生成独立版本。
- **现有规则。** AGENTS §6.11/12 将线上输入限制为直播并限定 YouTube/TikTok 聊天路径。S8 首批只导入本地用户音频/视频及已有字幕。线上录像/字幕链接需要独立产品决策、文档规则修订和平台准入。聊天凭据仍在原通道，媒体解析默认匿名，仅复用无密钥元数据。不得由通用工具读取浏览器资料、使用 Cookie/Key/第三方签名或回放回退。现行 YouTube 聊天 30 天清理继续生效；音频、转录、备份及 AI 派生物须独立确定允许范围与保留期，永久保留受平台政策优先约束。
- **Windows。** `scripts/build-windows.mjs` 的 SEA 资源与 Manifest 规则保留。可选组件放数据目录，启动通过受管绝对路径、固定参数、禁止 shell、控制工作目录/环境/PATH、校验签名或固定摘要；避免管理员主进程执行用户可替换的下载物，S1 做受限/普通用户进程验证，失败则阻塞发布。拒绝协议/重定向到私网、任意文件和设备；本机验证仅限受控夹具。检查重解析点、隧道/重定向来源、解码输入上限。限进程树和退出收尸，阻断后台孤儿。日志仅错误码、阶段和计数。
- **访问和 GUI。** routes/app 同一认证/Origin/Host；播放 Range 请求、导出、编辑、任务 API 与 SSE 都受保护。文件通过 Session 和资源 ID 定位，避免路径暴露；浏览器格式不兼容时仅在离线阶段生成受管播放缓存。播放可跟随校准后的时间轴，有缺口须显示。UI 按原 CSS tokens 与字典，延伸采集设置和历史详情。ASR 语言是候选引擎能力配置，与 `locale` / `aiOutputLocale` / 翻译阅读语言独立；十语键和占位符一致，新增持久偏好更新备份白名单。

## 4. 数据库、磁盘和时间轴

在实际实施时新增事务迁移及 repository，既有 `sessions` / `events` / 记忆写入路径保持兼容。历史记录默认显示未采集。建议的数据表职责如下，字段名在 S3 锁定。

| 实体 | 关键字段和约束 |
| --- | --- |
| audio_sources | session FK、来源类型、状态、可靠直播标识、时间轴策略版本、采集选项快照、停止/保存原因。每场可多来源，直播采集唯一活跃租约。 |
| audio_segments | source FK、纪元/媒体序号、文件相对键、字节、摘要、容器/编码、PTS、timebase、时长、入站 UTC、单调时间锚点、校准 ID、文件状态。唯一键包含来源、纪元与媒体序号，重复片段不计量。 |
| audio_gaps / timeline_anchors | source FK、UTC 或本地偏移边界、因由、误差、依据与修订。检测到缺失但边界未知时显式可空。 |
| speech_jobs / speech_segments | Session 或来源 FK、尝试和结果版本、状态、段级进度与模型/语言快照；语音记录含媒体偏移、估计 UTC 区间、原文、编辑文本/修订、检测语言、可空说话人、可追溯到音频及识别 provenance。原文及历史分析使用的版本固定。 |

封存协议为受管目录专用 `.partial` → 完成与探测 → 原子重命名 → DB 提交。每次启动对照日志/元数据补登记已封存文件、恢复可读残段或标为缺失，段失败保留之前文件。磁盘按场、全局配额和最小可用空间控制，低空间停止音频并保全聊天。自动清理仅在整个指定识别版本通过完整性校验、入库成功、且无使用租约时排队；先持久写删除意图再处理文件，重启幂等，保留 tombstone 和源证据。部分完成不触发删除。Session 删除、恢复出厂、数据目录迁移与备份必须专门处理文件引用。`relocation.mjs` 有固定 managed/copy dirs，`BACKUP_FORMAT.md` v1 固定 ZIP 条目，整库天然含将来转录。建议 v1 保持格式，恢复时凭归档现有文件与摘要核验可用性，音频独立导出且界面清楚说明转录会进入整库备份；完整音频可移植归档如需另立格式版本。目录迁移需 staging 校验音频、失败回滚和磁盘额度，禁止把二进制塞进 SQLite。明确生产清除策略与旧备份副本关系。

时间模型优先用适用的 HLS PROGRAM-DATE-TIME 或来源可信时间锚，保存原始 PTS/timebase/discontinuity；无来源绝对时间时用首收包 UTC + 单调钟锚，记录缓冲/传输延迟的估计误差。每个稳定时期以 `anchorUtc + (cuePts - anchorPts) * timebase` 映射到 epoch 毫秒；PTS 重置、更换源或明显漂移创建新锚。离线 decode/VAD 后的时间必须还原至原始媒体偏移，拼接图保留段间缺口。弹幕使用既有 occurred_at/received_at，对比来源语义与接收延迟，保留误差。历史补录可提供两个以上人工锚以检验漂移，无法校准时仅显示相对时间，联合分析标记低置信度或略过具体互动归因。真实验证用授权素材内定时标和对应带时间事件，测中位与 P95 误差、日内漂移和断点映射。

## 5. AI 输入、缓存和证据

模式 A 原有任务和分析路径，继续默认。模式 B/C 新建独立模式和协议版本，快照记录模式、转录修订、校准版本、范围、语言、Provider/模型与预算。已有 `src/ai/providers`、runner/runtime scheduler、`batching/tokens.mjs` 与层级聚合是复用点。基于现有 UTF-8 Token 估计核算完整输入，包括 JSON、条目 ID、提示词、输出和模型推理储备。测量与 Provider usage 的差异并收紧预算，超载窗口按时间再拆，长静音或明示缺口避免无效调用。初始窗口建议 2–5 分钟、以 15–30 秒可配置重叠做实验，重叠证据以稳定键去重。弹幕高密度时保留总量、采样覆盖率和遗漏区间；不把局部样本推断为全量。

局部请求把有 UTC 映射的语音和弹幕同窗按时间送入，模型区分有直接证据的明确回应、时间相邻、推测。证据引用由程序验证在该窗范围及属于该场，包含带类型 ID 和时间区间，不能用模型输出自造事件。结果分层聚合并保留跨层映射；稳定键覆盖证据及修订、窗口、模型、模式、协议、语言和预算版本，成功批次先入库，失败只补缺失阶段。编辑原文衍生物使新任务使用新缓存键，旧报告仍可追溯。用户按次选择并预览发送范围、估算成本。仅发必要文本和引用，不发音频、不使用真实 Provider 做默认测试。语音统一标记直播语音、说话人未知，S6 与原长期记忆写入隔离，翻译只读保存报告并继续使用协议规定的文本转换。S9 经证据与人工确认门禁后另定义直播内容、主播和互动记忆类型，保留时间、来源、不确定性及可撤销关系。

## 6. 性能测量和验收标准

以同机器同直播条件做 A/B（弹幕基线、音频独立、混流各至少三次，30 分钟常规及至少一次 4 小时 soak）；记录 Windows/CPU/GPU/磁盘、OBS 设置、child process 采样间隔，用进程树 CPU、工作集、GPU/显存、网络入站、磁盘写入和剩余空间、OBS 掉帧、弹幕延迟与断流。在本地受控 HLS 做相同媒体负载对照及网断、重复分片、时钟调整、换轨、过期、占满磁盘、崩溃和捕获期间重启。按码率估算每小时 MB = kbps × 0.45，128 kbps 约 57.6 MB/h，3 Mbps 混流约 1.35 GB/h 入站，均为计算示例。对独立源实际验证视频片段请求数为零。对 stream copy 校验输入/输出音轨属性与音频包哈希（考虑封装和 bitstream filter），并验证无识别进程、无模型 I/O、无 ASR GPU 资源。缺口和重复片段输出机器可核验账本。

ASR 优先使用取得许可的中、日、英单语样本，包含偶发外语词和术语，另测静音、音乐、连麦与游戏音轨。保留人工引用时间标，测中文/日文 CER、英文 WER、时间偏差、静音误触发、峰值 RSS/VRAM、RTF（耗时/媒体时长）和 4 小时恢复。同语料、同规范化、公平记录各引擎能配置的 beam 或 VAD，含无 GPU Windows 实机。以下是待确认的试验阈值：30 分钟音频采集使 OBS 掉帧率增量 ≤0.5 个百分点，弹幕 P95 增量 ≤200 ms，受控基准锚点 P95 对齐误差 ≤2 s。RTF 作为比较指标。现场阈值在 S1/S2 基线后冻结，超限记录并优先降并发/画质或关闭平台音频。联合模式用 4 小时夹具验证单请求预算、总预算、故障恢复、覆盖率、因果标签、证据解析和缓存零付费重跑；假 Provider 与真实小样本分别记录。

## 7. 阶段与验收门禁

S1.1 插在已验收的 S1 与待确认的 S2 之间。直播期间只采集，识别与模型加载等所有 ASR 工作在直播结束后才能调度。免费在线识别与本地识别同为候选，云端必须明确告知发送范围并由用户选择，本地模式禁止自动改用云端。中、日、英分别验收，支持手动指定主要语言；引擎支持时保留自动检测。偶发外来词、人名和游戏术语纳入单语样本，整段混语和逐句切换降为诊断项。保留静音、漏识别、分段和时间偏移的独立门禁。详见 [S1.1](LIVE_AUDIO_S1.md#s11-chrome-语音识别)。

| 阶段 | 开发范围 | 通过证据 |
| --- | --- | --- |
| S0 | 本报告、仓库和上游审查、最小独立验证 | 记录证据、缺口和后续许可/基线。用户确认后进入 S1。 |
| S1 | 隔离目录、本地短音频到长音频，CPU 优先、GPU 对照，可选模型下载原型 | 安全启动和中断，离线无网络推理，三语和混语准确率/资源表，模型完整性、恢复、删除；验证 CPU-only 机可用。 |
| S1.1 | Chrome Web Speech 云端与本地文件音轨；另审查 Live Caption | 先验无麦克风直入、免费条件与结果可读性，再按路线进入准确率、长音频与恢复验证。S2 等待确认。 |
| S2 | 受控本地源 stream copy / 分段，并在授权门禁后做 YouTube 实时试验 | 音轨/网络/OBS 指标、录制期间未运行 ASR、断流和缺口、磁盘耗尽、音频失败但聊天继续。无授权用 HLS 基准继续公共模块，平台维持未支持。 |
| S3 | Session、SQLite 迁移、目录及时间轴 | v16 样本升级/恢复，旧历史和金额计数一致，双场隔离，跨 PTS 重置与缺口，崩溃补登记、迁移与删除回滚。 |
| S4 | 自动/手动/批量识别、暂停/取消/重试/持久化 | 同机另一直播时等待、未知直播态等待、成功段复用、并发竞态、磁盘与任务恢复，失误不得删除原始音频。 |
| S5 | 沿用采集页和历史详情，模型与媒体管理、语音查看编辑导出 | 十语亮/暗验收，状态含未采集至已删除，音频播放/时间跳转、搜索/过滤、双轨时间轴、TXT/SRT/VTT/JSON、保留原始文字及授权访问。 |
| S6 | A/B/C，按时间和预算分组，复用 Provider 与翻译 | 三模式独立，A 与旧路径对照，B 无聊天，C 本窗联合，成本预算与证据 ID 验证，故障只补缺失窗口、既有记忆不污染。 |
| S7 | Bilibili/Twitch/抖音/TikTok 分站接入 | 每站授权实样、免登录条件、轨道与负荷记录、拒绝/下播/重连/多场隔离及真实 EXE。缺证站不启用。 |
| S8 | 本地音频、视频和字幕补录 | 时间锚编辑和修订、去重、已有结果保护；线上录像链接待另行决策。 |
| S9 | 跨场内容及互动记忆，评估说话人确认 | 错误 ASR、身份未知、重复与乱序证据不覆盖可靠事实，证据和修订可追溯。 |
| S10 | 回归、性能、稳定性、Windows EXE、说明及发布门禁 | 默认关闭无附加下载，真实 clean Windows、无 GPU、升迁备份、UAC/Manifest、授权来源/许可证/资产哈希，README 与 Release Notes 仅描述实测；远程动作需另行授权。 |

## 8. 本地最小证据

Node v24.22.3 用 `DatabaseSync(':memory:')` 跑实际 `migrate()` 至 16，随后仅建 TEMP 表。输入第一段 PTS 锚 9000 ms、UTC +5000 ms，语音点 PTS 12000 ms 得 UTC +8000 ms，误差 1200 ms。第二段 PTS 归零、UTC +21000 ms，语音点 PTS 2000 ms 得 UTC +23000 ms，误差 1800 ms。两事件间距保留为 15000 ms，断言通过。最小试验验证跨段锚点表达，真实延迟、断线恢复和媒体测量仍待实测。仓库回归执行记录见 [TEST_PLAN](../TEST_PLAN.md)。
