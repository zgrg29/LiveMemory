# YouTube 历史直播字幕与音轨 · S1.2

> 正式集成补验使用用户提供的获准样本，实际取得日语自动字幕正文与独立 AAC，覆盖原语和媒体时间码。原 S1.2 数据保留。新结果与当前限制见 [开发版测试记录](../TEST_PLAN.md) 和 [使用说明](../guide/YOUTUBE_TRANSCRIPTS.md)。

2026-12-09。以 v0.20.0 发布记录提交 `14f1282` 为基线。研究范围是已经由 LiveMemory 记录的 YouTube 直播。普通上传视频仍不进入产品。S0、S1、S1.1 原型与结果保留；本轮只有独立研究脚本和文档。生产 Schema 仍为 16。

## 实测

遵循数据位置配置定位正式库。源目录未见 WAL 或 rollback journal；以文件系统只读复制到忽略目录，源前后复查 sidecar，使用 Node SQLite `readOnly: true` 打开副本且 `quick_check=ok`。复现时需使用退出后的完整数据库或预先取得的一致快照，不得用单文件复制代替活动 WAL 库的快照。脚本仅汇总计数和时间，公开记录省略 Session 和视频标识。

- 15 场真实已结束 Session，15 个不同且合法的 Video ID，全部来自 `sessions.platform_room_id`。6 场已有导入报告，9 场无报告。记录起点范围 2026-11-18–12-05 UTC，监控时长约 46 分–3 小时 52 分。
- `platform_started_at` 15 场均空。24,766 条 chat 中有 24,765 条保有非空原文；24,766 条的 `occurred_at` 与 `received_at` 均不完全相等。时间不相等只说明两个字段不同，不能证明平台时钟准确。保留策略到期后，字幕模式可继续，联合模式必须如实显示原文覆盖率。
- 默认沙箱 DNS 无法解析 YouTube，网页工具也无法打开抽查样本。经普通网络路径用 curl 匿名访问观看页，八场均 HTTP 200，同 Video ID 的 player metadata 报告已结束归档。没有提供 Cookie、账号、API Key、代理或付费服务。以下是页面声明的元数据，八场的实际播放、字幕内容和独立音轨传输均未验证。

| 样本 | 已有弹幕报告 | 录像时长 | 页面列出的 ASR 轨道 | 候选独立音频格式 | 监控启动减页面开播 | 媒体时长减开播至结束 |
| --- | --- | ---: | --- | ---: | ---: | ---: |
| A | 否 | 1:34:20 | en、ja | 16 | +116.372 s | +4 s |
| B | 否 | 0:46:50 | en、ja | 4 | +31.553 s | +5 s |
| C | 否 | 0:56:22 | ja | 12 | +89.421 s | −17 s |
| D | 是 | 2:41:28 | ja | 12 | +83.374 s | +2 s |
| E | 否 | 1:28:58 | en、ja | 16 | +12.808 s | +6 s |
| F | 否 | 3:09:44 | ja | 8 | +26.193 s | −2,529 s |
| G | 是 | 3:10:08 | ja | 12 | +166.929 s | +3 s |
| H | 是 | 4:15:41 | en | 12 | +9,582.847 s | +4 s |

语言是轨道标签，真实主讲语言及轨道质量未核验。名称/非 ASR 标记只能提供候选，缺少 ASR 标记时保留未知来源，直到有可靠证据表明为上传或人工编辑。真实人工轨、真实无字幕录像、真实字幕下载及字幕时间码、独立音轨传输与长录像下载全部为 `NOT-OBSERVED`。本轮样本有轨道元数据，未拿到可下载和再处理的明确依据。观看页公开可访问与下载权是两件事。另以 FFmpeg 7.1 处理自主生成的 3 秒无字幕 MP4，stream copy 成功生成仅含 AAC 的 3 秒 M4A，解码通过；26 KiB 音频负载，视频为 0 KiB。该结果覆盖本地抽轨，完整输入 MP4 已在本地。通过合成 WebVTT 验证毫秒、小时、重叠与原文保留，尚未验证真实平台返回格式。

## 获取选项与许可

| 路径 | 能力与局限 | 分发判断 |
| --- | --- | --- |
| YouTube 观看页及「显示文字记录」 | 观看页匿名元数据已实测。官方文字记录随播放器跳转，可提供交叉核验；无稳定匿名下载承诺。自动字幕可在归档后重新生成并与直播字幕不同。官方说明超过 12 小时可能根本不归档。 | 观看页只作观察，网页结构可变。 |
| yt-dlp | 支持人工/自动字幕、带时序格式和独立音频选择；本轮未运行下载。匿名可能遇到 403/429、签名运行时及 PO Token 依赖。遇到挑战、权限拒绝或限流即停止，保留故障类型。 | 源码 Unlicense；各发布资产需逐一审查，官方捆绑 EXE 带 GPLv3+ 组合许可。Windows 独立文件存在，内置 SEA 暂无许可与维护结论。 |
| youtube-transcript-api | MIT，提供语言、是否生成及 start/duration。无音频路径。匿名无需自备 Key 的设计受平台变化影响；源码存在 IP 阻止、429 和 PoTokenRequired 分类。本轮没有对样本执行字幕下载。 | Python、requests、defusedxml 等需独立封装和审核，避免变成主程序运行时依赖。 |
| 官方 Data API / Studio / Takeout | Data API 可报告实际开播时刻；字幕下载需 OAuth 及编辑权限，无法作匿名通用方案。创作者可用平台提供的 Studio/Takeout 导出自有素材，在 LiveMemory 本地导入。 | 本轮不恢复 OAuth 采集，也不要求申请开发者 Key。 |
| YouTube.js | 活跃的 MIT JavaScript InnerTube 客户端，可作为元数据与协议变化参考；公开源码仍调用私有接口，真实字幕/音频未试。 | 有运行时依赖，不能直接加入零依赖 SEA 主程序；可用性与许可边界独立审查。 |
| FFmpeg | 已实测本地抽取；可读取获准的独立流，但本身不负责发现 YouTube 授权媒体入口。多个小时应有分段、续传、大小上限和磁盘预算。 | 7.1 研究构建非发行候选，评估最小 LGPL-only 可替换组件，审核实际构建、依赖、源码提供义务。 |

来源：[YouTube 服务条款](https://www.youtube.com/t/terms) · [直播归档](https://support.google.com/youtube/answer/6247592) · [自动字幕](https://support.google.com/youtube/answer/6373554) · [文字记录](https://support.google.com/youtube/answer/15930243) · [Data API captions](https://developers.google.com/youtube/data/guides/implementation/captions) · [Data API videos](https://developers.google.com/youtube/data/reference/rest/v3/videos) · [Studio/Takeout](https://support.google.com/youtube/answer/56100) · [yt-dlp 与资产许可](https://github.com/yt-dlp/yt-dlp#license) · [PO Token 指南](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide) · [youtube-transcript-api 源码](https://github.com/jdepoix/youtube-transcript-api) · [YouTube.js 依赖与许可](https://github.com/LuanRT/YouTube.js/blob/main/package.json) · [FFmpeg 许可](https://www.ffmpeg.org/legal.html)。

## 时间轴与数据隔离

当前 YouTube service 将 Video ID 写入 `platform_room_id`，可将页面开播时间传入 `platform_started_at`；SessionManager 的 `started_at` 是本机开始记录时刻。mapper 优先取 `timestampUsec`，缺失才取接收时刻。八个样本中，七场最早 chat 比页面开播早约 1.8–231 分钟，可能涉及等待室聊天等，不能从结果判定原因；最晚启动的监控迟于开播 2 小时 39 分 43 秒。样本 F 的录像时长比页面直播跨度短 42 分 9 秒，最后一条 chat 按候选零点计算比录像标称终点晚约 41 分 55 秒。保留这些弹幕及原始时钟；不得把它们吸附到媒体零点。八场均为 `unmapped`。起止时间差只能帮助发现异常，不能区分开场填充、尾部处理、裁剪或时钟误差。以后用经已知事件或经核验的原始录像锚确认媒体零点，编辑过的媒体用逐段映射或降级；记录来源、偏移、误差范围、缺口和版本，时间匹配只供候选关联。Chrome 无可靠原生区间时保留未知区间或仅保留可验证的分段包络。

现行画像链路在 `src/memory/export.mjs` 按 Session 和 viewer 读取该观众的聊天，`embedded.mjs` 解析与约束证据，`engine.mjs` / `store.mjs` 写事实；文本分析 Provider 由 `src/ai/providers/` 独立管理。新流程按四层分离：

1. **获取**。按已记录 Session 查合法原语字幕，其次获取获准独立音轨，最后等待或由用户导入。轨道保存语言、自动/人工/未知类型、来源、原文、媒体时间、取得时刻、哈希与版本。允许用户选择重新识别。
2. **转录**。独立 Speech Recognition Provider 接口报告语言、时标精度、引擎/模型版本、取消、错误、资源和用量。whisper.cpp 是集成基线，faster-whisper 是对照，Chrome 是候选，自备 Key 的云端 ASR 必须由用户显式选择、独立保管凭据。没有预选唯一引擎。
3. **存储**。字幕、媒体、时轴映射和 B/C 报告只关联 Session；以内容哈希与参数版本复用成功阶段。修订追加，失败、重试及重启保留已成功阶段。工作区按任务隔离，清理和备份单独验收。
4. **分析**。A 走现有独立弹幕及画像流程；B 只读字幕；C 读取本场两种原始流与引用。B/C 用独立 job 类型、队列、输入投影、Prompt、Schema、结果仓库，禁止调用画像写入接口。持久化按类型验证，拒绝 B/C 响应携带画像字段；画像导入只接受该观众自己的 chat 证据。翻译仍按报告模式与修订读取。长场按媒体段或不确定范围选择弹幕窗口，估算输入和输出预算，重叠区用稳定 cue/event 引用去重，按批保存后分层汇总。未对齐时保留各来源独立顺序和证据，降级为主题关联。无论先做 A、B、C 或显式重做，完成和版本均独立，C 从原文生成；仅用户独立选择 A 时才走画像流程，同一弹幕证据去重。保留“主播提及观众喜好”对抗样本，验证 C 可记载提及，画像与长期记忆数据库逐项保持一致。

正式状态应区分 live、归档处理中、录像可用但字幕未发现、字幕可用、需 ASR、不可访问（原因未知）、已删除/私密、会员或其他权限限制、临时网络错误与 429。只在有明确证据时标具体原因。用户可手动复查；自动重试建议单任务有界、跨场全局低并发、尊重 Retry-After，加抖动，遇权限错误停止，观察到真实行为后确定间隔与上限。

## 复现

`node --test research/speech-s12/probe.test.mjs`。使用退出后的完整库快照，按监控起点倒序、从 0 开始选样。在允许的条件下通过普通观看页取得 HTML，放在 `tests/.tmp/`。单页也可读取 stdin。研究工具从 HTML 仅输出粗粒度状态和轨道摘要，不返回媒体 URL 或正文。原始页面和快照均不得提交。

```powershell
# $videoId 为第一条 Session 的已核对 Video ID
curl.exe --fail --silent --show-error --max-time 20 -o tests/.tmp/s12-watch-0.html "https://www.youtube.com/watch?v=$videoId"
if ($LASTEXITCODE -ne 0) { throw "观看页检查失败：$LASTEXITCODE" }
node research/speech-s12/audit.mjs tests/.tmp/s12-snapshot.db 0=tests/.tmp/s12-watch-0.html
node research/speech-s12/vtt.mjs --file tests/.tmp/authorized.vtt
$ff = (Get-ChildItem tests/.tmp/s1/python/imageio_ffmpeg/binaries/*.exe).FullName
& $ff -n -f lavfi -i color=s=160x90:r=10 -f lavfi -i sine=frequency=440 -t 3 -c:v mpeg4 -c:a aac tests/.tmp/s12-synthetic.mp4
& $ff -n -i tests/.tmp/s12-synthetic.mp4 -map 0:a:0 -c:a copy tests/.tmp/s12-audio.m4a
& $ff -hide_banner -i tests/.tmp/s12-audio.m4a -f null NUL
```

研究门禁仍待人工字幕、真实 cue、无字幕录像的合法独立轨传输、时轴地面真值与多语言长测。使用创作者自有直播的人工字幕导出、自动字幕导出、无字幕授权媒体作第一批配对样本。正式发布前须明确每条获取路径的许可和失败后回退策略。
