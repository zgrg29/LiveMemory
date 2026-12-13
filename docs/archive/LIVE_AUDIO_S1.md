# Windows CPU 离线语音 · S1 验证

> 2026-12-09：下文的后续阶段编号为历史方案。S1/S1.1 实测和未完成项保留，当前从 [S1.2 YouTube 归档研究](LIVE_AUDIO_S12.md) 继续；分期见 [路线图](../ROADMAP.md)。

此文记录原型、可重复步骤和实际证据。直播接入与既有系统的整合设计见 [S0](LIVE_AUDIO_RESEARCH.md)。S1 工具在 [research/speech-s1](../../research/speech-s1)，使用开发环境 Python 3.13。原型在独立进程中调用 FFmpeg 与识别引擎，结果仅写给定文件。发布产品继续采用 Windows SEA，原型未进入主进程或应用依赖。

## 复现

准备 Windows x64、Python 3.13 与独立测试目录。下面的镜像路径是本轮选择的研究资产。只运行经验证的二进制，不在管理员 LiveMemory 中执行这些研究工具。根目录与模型路径均可替换成已有的已核验资产。

```powershell
$rt = (New-Item -ItemType Directory -Force tests/.tmp/s1).FullName
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:TMP = $rt
$env:TEMP = $rt
python research/speech-s1/test_prototype.py
python -m pip install --target "$rt/python" faster-whisper==1.2.1 ctranslate2==4.9.2 av==19.0.2 numpy==2.5.5 onnxruntime==1.32.0 imageio-ffmpeg==0.6.0
$env:PYTHONPATH = "$rt/python"
$ff = (Get-ChildItem "$rt/python/imageio_ffmpeg/binaries/*.exe").FullName
curl.exe -fL https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-bin-x64.zip -o "$rt/whisper.zip"
if ((Get-FileHash "$rt/whisper.zip").Hash -ne 'D824B1E37599F882B396E73F1EE0BFD5D0529F700314C48311DCBD00B803321D') { throw 'Unexpected whisper.cpp zip' }
Expand-Archive "$rt/whisper.zip" "$rt/cpp" -Force
$whisper = "$rt/cpp/Release/whisper-cli.exe"
foreach ($asset in (Get-Content research/speech-s1/model-assets.json -Raw | ConvertFrom-Json)) {
    python research/speech-s1/prototype.py fetch $asset.url "$rt/models/$($asset.target)" $asset.sha256 $asset.bytes
    if ($LASTEXITCODE -ne 0) { throw "Failed: $($asset.target)" }
}
python research/speech-s1/benchmark.py corpus "$rt/corpus3" --revision 70bb2e84b976b7e960aa89f1c648e09c59f894dd
foreach ($size in 'base','tiny') {
    python research/speech-s1/benchmark.py score cpp "$rt/models/whisper.cpp/ggml-$size-q5_1.bin" "$rt/corpus3" "$rt/cpp-$size" --cpp $whisper --ffmpeg $ff
    if ($LASTEXITCODE -ne 0) { throw 'whisper.cpp score failed' }
    python research/speech-s1/benchmark.py score faster "$rt/models/faster-whisper-$size" "$rt/corpus3" "$rt/faster-$size" --ffmpeg $ff
    if ($LASTEXITCODE -ne 0) { throw 'faster-whisper score failed' }
}
& research/speech-s1/verify.ps1 -Root $rt -Ffmpeg $ff -Whisper $whisper -Corpus "$rt/corpus3"
```

单文件可用 `prototype.py run ENGINE MODEL INPUT OUTPUT --ffmpeg PATH`，cpp 另加 `--cpp PATH`。如需取消，传入指向起初不存在文件的 `--cancel-file PATH`，运行时创建此文件。返回码 130 表示取消，1 表示错误。可以传入 `--source-id` 和 `--offset-ms` 拼接独立媒体分段坐标。默认 4 个 CPU 线程，Windows 降低子进程优先级，每次转录隔离。下载子命令分别校验长度和 SHA-256、命中时重验哈希、通过后原子更名，短读或校验失败保留已有文件。下载中断重试从文件开头开始，生产按需安装待实现 HTTP Range 续传和进度。

## 环境和评估规则

Windows x64 NT 10.0.26300，Intel N97，4 个逻辑处理器，Python 3.13.15。whisper.cpp v1.8.3，CPU `-ng`，官方 ZIP SHA-256 见上。FFmpeg 7.1 essentials，实际二进制 SHA-256 `2ce797a0f88d7f067180338fb227f7b1928ea727bd9a4d7a1d022f7c52af71a3`，此次构建启用了 GPL/version3，只供本地验证。faster-whisper 1.2.1、CTranslate2 4.9.2，CPU int8。FFmpeg 将输入第一音轨转为 16 kHz、单声道、signed PCM16 WAV。faster-whisper 接收从该 WAV 转出的 float32 PCM，避免再次经 PyAV 解码。直接将 WAV 路径交给 faster-whisper 1.2.1 在此处遇到 PyAV 19.0.2 不接受 `metadata_errors`，属于 S1 依赖组合的可复现兼容性问题，PCM 输入已通过实际对照验证。

[FLEURS](https://huggingface.co/datasets/google/fleurs) 为 CC BY 4.0。每种语言取固定版本 test 音频归档中最先匹配官方 TSV 的 3 条，保留原始人工参考、归档名和音频哈希。FLEURS 是朗读语料。另以该语料生成混语、长停顿和多人声顺序拼接夹具，并加入静音及人工音调测试。真实直播口语、快语、昵称、游戏和真实音乐干扰待后续取得授权素材测试。首次尝试数据集 viewer 接口分别返回 501、422，最终改用固定 revision 的上游 tar.gz 与 TSV 流式提取，音频不入 Git。

同一语料、指定语种、4 线程、beam 5、VAD 关闭做横向对照。每条独立进程，计时包括进程启动、模型载入、实际推理及结果写出，FFmpeg 解码另计。RTF 为识别阶段墙钟 / 输入时长，属于观察数据。平均占用以子进程 CPU 秒 / 墙钟秒表示，如 3.0 约等于 4 逻辑核心容量的 75%。峰值使用 Windows peak working set（MiB）。faster-whisper 单独保留模型加载与识别时间，whisper.cpp 保留 upstream 计时行。两引擎解码策略并非逐参数等同，量化精度也不同。中、日文 CER 使用 NFKC、大小写折叠并删除标点、空白及其他非文字/数字类别。中文不做简繁等价合并。英文 WER 使用大小写折叠、按连续字母/数字分词，缩写拆词。误差分子为 Levenshtein 编辑次数，分母为参考字符或词数。识别正文和参考原文保留在本地 JSON。

## 四组同语料实测

每组使用同样的 100.80 秒语料（中文 32.52 秒、日文 37.50 秒、英文 30.78 秒）。下表为单轮数据。模型载入报的是每组 9 次独立进程的中位数，计时点在两个引擎中不同。

| 引擎 / 模型 | 中文 CER | 日文 CER | 英文 WER | 识别阶段秒 | RTF | 加载中位秒 | 平均 CPU 核 | 峰值 MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| whisper.cpp base Q5_1 | 32.1% (26/81) | 33.3% (54/162) | 11.0% (8/73) | 89.87 | 0.89 | 0.167 | 2.60 | 218.8 |
| whisper.cpp tiny Q5_1 | 25.9% (21/81) | 58.6% (95/162) | 23.3% (17/73) | 52.64 | 0.52 | 0.107 | 2.96 | 159.1 |
| faster-whisper base CPU int8 | 23.5% (19/81) | 33.3% (54/162) | 13.7% (10/73) | 44.57 | 0.44 | 0.934 | 2.09 | 318.9 |
| faster-whisper tiny CPU int8 | 19.8% (16/81) | 42.6% (69/162) | 17.8% (13/73) | 25.41 | 0.25 | 0.492 | 2.01 | 222.6 |

模型主文件大小为 whisper.cpp base 59,707,625 B / tiny 32,152,673 B，CTranslate2 base 145,217,532 B / tiny 75,538,270 B（另有 tokenizer、词表和配置）。faster-base 此轮用时约为 cpp-base 的一半，中文错误量更低，日文相同，英文 cpp-base 少 2 个编辑。tiny 在这三个中文片段上有更低的 CER，但两引擎的日文、英文误差均较 base 高。建议以 **whisper.cpp base Q5_1 作为下一阶段 Windows 集成基线**，其工作集和下载体积更小，且可用独立 CPU CLI，不要求 Python；继续保留 faster-whisper 作为对照。九条朗读样本不足以确定面向用户的默认模型；Small 优先补测，Medium / Large-v3-turbo 和 GPU 在更大语料与另一个硬件档位评估。耗时单轮未做置信区间，不将 RTF≤1 设作门禁。

格式测试使用同一个英语片段生成 AAC/M4A、MP3、Opus/WebM，经 FFmpeg 解码再实际识别。三个格式的归一化音长均为 10.560 秒，结果时间为 12.000–22.000 秒（12 秒 source offset），英文正文一致到词级评分。数字时间仅为媒体时间，此试验未标注逐词开始或真实主播时钟。

原始结果可在本地隔离目录 `tests/.tmp/s1/{cpp-base,cpp-tiny,faster-base,faster-tiny}` 查阅。各目录的 summary.json 有 clip 级人工参考、原始识别文本、编辑数、耗时和采样指标；单文件 JSON 另含各段及引擎原始时间。语料音频、模型、缓存和中间数据都在忽略目录，未提交。

## 长音频、静音、隔离

195 秒夹具在 3、25、61、121、177 秒放置中、日、英、中、日五段朗读，区间由输入 PCM 坐标确定。两套 base 启用 VAD 与自动语种，整段都判为日语。whisper.cpp 用 31.32 秒（峰值 243.6 MiB）输出 4 段，重复日文，漏中文和英文；faster-whisper 用 10.47 秒（337.2 MiB）输出 13 段，保留中日文但漏英文。两个引擎都有片段跨越已知静音，例如 cpp 69.070–181.630 秒、faster 126.750–178.580 秒。37.380 秒三语夹具同样出现英文漏识别和选定语种牵引。位置已知，参考文本没有人工标注的发声边界，故不计算逐词偏差。单独测得一次 5.074 秒合成音频的 cpp 原始结束点为 7.200 秒，规范化限制在 5.074 秒。将同一夹具的前三个源片段独立送入，两引擎均自动检测出 zh、ja、en，恢复了整段测试中缺失的英文。三段首个输出起点分别为 3.000、25.000、61.000 秒，六个结果均留在各自媒体区间内。起点对应切片偏移，仅证明映射与隔离，不能作为发声起点误差。建议生产接入按声学窗口或已有媒体段分别推理和保留缺口，将音频原始锚与有疑义的 ASR 边界分开。

12 秒纯静音和 12 秒合成音调，打开 VAD 后两套引擎均输出零段。关闭 VAD 的同一纯静音中，cpp 原始输出 `[BLANK_AUDIO]`，faster 输出 `You`。人工音调测试只能证明当前夹具上的无声/非语音行为，实际背景音乐、叠话和持续录制小时级压力仍待测。

真实识别在 FFmpeg 解码结束、进入 whisper.cpp 进程后触发取消，返回 130，原 WAV 哈希一致，未生成结果，暂存目录已清理。受控进程测试还验证了运行中取消释放文件、非零退出，以及强制结束已绑定 Windows Job 的父进程后，子进程句柄在 5 秒内进入退出状态。损坏输入实际被 FFmpeg 拒绝，输入字节保持、没有输出结果。模型清单 11 项实下载并复核缓存；错误哈希在受控测试中保留旧文件。已独立复制并用 **whisper-cli.exe、whisper.dll、ggml.dll、ggml-base.dll、ggml-cpu.dll** 五个文件完成本机 CPU 转录，合计 2,251,264 B（不含模型、FFmpeg、许可证文件和系统运行库）。本机已具备的系统运行库不代表干净 Windows 的依赖已确认。

## 结果接口与后续整合

推荐离线输入为受管媒体文件，统一分析副本为单声道 16 kHz PCM16 WAV，源 AAC/Opus 原样保留。PCM 约 115.2 MB/h，S2/S3/识别任务整合时应逐段解码并在失败后重试缺失段，限制解码磁盘配额，避免将几小时读入单 worker 内存。输入上限与超时是开发原型配置。当前解析开始与结束相对解码后的媒体或调用方传入的 source offset。统一 JSON 包含版本、来源 ID、offset、时长、引擎、模型、指定/检测语种、已排序的带时间戳原文、可空编辑/说话人数据及独立的原始引擎输出。引擎时间戳可能含输入后的填充，把交叠部分截到真实结尾，完全在填充区内的片段仅保留在原始输出。后续依照 S0 存储原始 PTS/timebase/纪元与锚点不确定度，只有节目时间可验证时才映射 UTC。模型 revision/hash 应由受管资产清单与任务快照绑定，逐段语种及说话人未知时保持可空。

Windows 进程使用 Job Object 的 kill-on-close，取消时显式终止并等待本任务的子进程。启动到加入 Job 存在窗口，S1 验证的是已加入 Job 的子进程。生产需在进程执行前归入 Job，并验证低权限 token、DLL 搜索路径、撤销执行和崩溃清理。当前适配入口以独立任务承接，正式调度应在启动前与全局直播状态闸门绑定，正常启动 LiveMemory 不导入模型或启动工具。Windows 分发优先审查 whisper.cpp CPU 独立版本，派生 GGML 权重和 VAD 各自按资产登记 MIT 标签及出处。Python、CTranslate2 与其依赖目前仅作对照。FFmpeg 发行候选需锁定最小 LGPL-only 构建、精确源码与配置，审核全部 DLL/转码依赖和合法替换；本轮 GPL 构建不作为候选发行物。干净 Windows、签名、换机与安全启动仍需独立验收。[whisper.cpp 发布](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.3) · [faster-whisper 模型](https://huggingface.co/Systran/faster-whisper-base) · [Silero 转换模型](https://huggingface.co/ggml-org/whisper-vad) · [FFmpeg 发行许可](https://ffmpeg.org/legal.html)

## 基线故障与 S2

独立复测将 3 类 S0 失败分开。允许本机回环后 YouTube 用例通过，原 `EACCES` 与工具隔离一致。仓库测试目录内仍有 Cookie 清理 `EPERM` 和原凭据状态断言失败，改用现有 `LIVEMEMORY_TEST_TMP_ROOT` 指向隔离系统 temp 后该组 14/14。现有 CookieStore clear 捕获文件删除异常而仍返回 true，文件无法删除时状态可重新读到旧值，应另案处理。全量无回环限制、仓库临时目录运行 1345 通过 / 3 失败 / 2 跳过，其中第三项是主播 HTTP 搜索，其固定 2026-11-01 数据遇到实际时钟下的 YouTube 保留清理。独立复测墙钟失败、只覆写 Date.now 到 11 月初后通过，属于既有时间敏感测试夹具问题。未修改原测试或生产逻辑。

S2 仍从受控 HLS 启动，验证独立音轨、混流实际入站字节、stream copy 和掉线缺口。应增加可回放的已知时标 fixture，在切段/重连和 PTS 重置场景保留 capture anchor，不把 ASR 末端时间戳误认为可靠媒体时钟。真实平台需逐站通过权限和访问边界；没有明确的许可来源时仍以本地 HLS 验证媒体链。选择最终默认模型前需扩大各语种、真实直播噪声和术语样本并做人工对齐，禁止据这 9 条朗读样本推广总体准确率。

## S1.1 Chrome 语音识别

### 三条路线与浏览器版本

| 路线 | 输入与输出 | 判断 |
| --- | --- | --- |
| Chrome Live Caption | Chrome 自己给媒体加字幕。Chrome 帮助列出中文、日语、英语。字幕本地生成，启用 Live Translate 才会发送字幕；媒体源可以是浏览器能播放的本地文件。 | 公开资料未找到网页可读字幕、全量导出或原生时标接口。浏览器字幕浮窗不属于页面 DOM。暂不走界面抓取，仅保留人工比较价值。 |
| Web Speech 云端 | `SpeechRecognition` 或 `webkitSpeechRecognition`，使用 `start(audioTrack)`，`processLocally=false`。Chromium 实现显示 Chrome 的浏览器端会向 Google 识别服务发音频；网页读取 final 文本。 | 公开浏览器 API 可供应用调用。服务配额、批转录用途的长期条件和供应保障仍待确认。 |
| Web Speech 本地 | 同一结果 API，明确 `processLocally=true`，用 `available({langs,processLocally:true})` 按语言查询，`install()` 由 Chrome 管理下载。SODA 是 Chromium 接入本地识别的组件路径，语言包由浏览器管理。 | 缺包、下载失败、策略限制均单独报告。用户选本地时不自动转云。Live Caption 与本地 Web Speech 可能共用组件，但配置、切分、模型版本和准确率不能因此视为等同。 |

此前若是网页给出可编程结果、无下载且联网，最可能是传统云端 Web Speech。若是 Chrome 无障碍浮窗，最可能是 Live Caption。只有旧代码设置了 `processLocally` 或有离线/语言包证据时，才有理由认作本地 Web Speech。参见 [Chrome Live Caption 帮助](https://support.google.com/chrome/answer/10538231)、[Chromium 云端实现](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/speech/network_speech_recognition_engine_impl.cc)、[Chromium 本地分派](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/speech/speech_recognition_manager_impl.cc)。

MDN 的 [SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)、[start](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/start)、[使用指南](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API) 和 [processLocally](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally) 均可读，与 [WebAudio/W3C 社群草案](https://webaudio.github.io/web-speech-api/) 交叉核对。音轨重载见 [Chrome 135 发布资料](https://developer.chrome.com/blog/chrome-135-beta) 和 [发布跟踪](https://chromestatus.com/feature/5178378197139456)。本地功能见 [Chrome 139 发布说明](https://developer.chrome.com/release-notes/139) 和 [实际发布跟踪](https://chromestatus.com/feature/6090916291674112)，发布说明里的版本不能代替逐平台实测。Windows x64 10.0.26300、N97、Node 24.22.3 本机正式版 Chrome **154.0.8037.98**、Edge **157.0.4341.60**。截至 2026-12-08 查到普遍推送的 [Chrome Stable 158](https://chromereleases.googleblog.com/2026/12/stable-channel-update-for-desktop.html) 及小规模 [Early Stable 159](https://chromereleases.googleblog.com/2026/12/early-stable-update-for-desktop.html)。本机实测只涵盖上述已安装版本。

### 开源项目与复用范围

| 项目 | 审查结果 |
| --- | --- |
| [BinyamMamo/live-captions-extension](https://github.com/BinyamMamo/live-captions-extension) | 可访问，根目录显示 1 个提交，未见许可证。扩展要求 MV3、tabCapture、offscreen，开发工具走 Node，package 无外部依赖。[转录实现](https://raw.githubusercontent.com/BinyamMamo/live-captions-extension/main/extension/src/audio/transcription/webspeech-transcriber.js) 确认显式传 track、按模式设置本地、按索引读取 final、处理 onend、有限退避重启。持续 live track 重启间隙可能丢字，不能直接转用为可恢复文件任务。项目记录了字幕导出与时间轴设计，真实扩展端到端仍有验证缺口。只借鉴方案。 |
| [VoiceScribe](https://github.com/AyushSingh110/voicescribe) | 标签页、英文、Whisper/Web Speech 混合及 TXT 导出。项目声明私有且未授权再分发，未见 Release。只作候选线索。 |
| [Local Scribe](https://github.com/goshrum/local-scribe) | MIT，核对时 9 个提交。Web Audio 解码、transformers.js Whisper worker、WebGPU/WASM、分块与导出。文件和时间戳流程可参考，模型与依赖仍须分开审查。 |
| [WhisperLive](https://github.com/collabora/WhisperLive/tree/main/Audio-Transcription-Chrome) | 标签页采集、SRT 和 VAD 的替代设计，需要 Whisper 服务。未纳入本轮 Chrome 内置识别复用。 |

未找到同时满足可复用许可、已有文件批转录、可恢复时间轴且使用 Chrome 内置识别的成熟实现。原型独立编写。LiveMemory 采用仓库 MIT 许可，Chromium 开源代码、Google Chrome 专有发行、SODA 组件/权重及在线服务各自适用各自条款。此方案只调用户已安装浏览器的公开 API。EXE 无需封装 Chrome、语言包或扩展。能力探测按浏览器、平台、构造器及语言包结果判定。严禁把浏览器函数存在当成后端可用，旧版可能无视多余的 `start` 参数。

### 运行与复测

运行 `node research/speech-s11/server.mjs 48317`，使用独立 Chrome 资料目录打开 `http://127.0.0.1:48317/`。在隔离资料中将站点麦克风设为阻止，先查询本地包，逐个语言明确点安装并再次查询，选一个 S1 FLEURS 音频及相符语言，分别运行云端、本地，保存 JSON。云端测试只允许获准传输的 FLEURS 公共语料。16/48 kHz 等输入由浏览器解码，原型全文件解码且限 32 MiB，只用于短样本。页面从文件读取 SHA-256，创建 AudioBufferSourceNode，唯一连线是 MediaStreamAudioDestinationNode，再将 live track 交给识别器。无 getUserMedia、虚拟声卡或扬声器连线。若要读取其他标签页音频则另需经授权的捕获机制。AudioWorklet 可做流式 PCM/重采样/VAD，不能将 Web Speech 变成批量 PCM API。HTMLMediaElement.captureStream 可用于 Chromium 媒体元素，受播放时钟、源轨生命周期和浏览器支持约束，本次选择明确无输出连线的 Web Audio 路径。

自动对照使用无外部依赖的 Node 24 runner。以 Chrome 自身启动参数 `--remote-debugging-port=0`、`--user-data-dir=<隔离测试目录>` 打开上面的页面，可加 `--headless`。在 Windows 声音设置或设备管理器禁用物理输入与虚拟输入，使用 `pnputil /enum-devices /class AudioEndpoint` 确认状态。实际运行网络阻断试验时保留 loopback，禁用外网路由或使用隔离环境的出站规则，先确认云端负对照失败再运行本地三语。用等长静音做负对照，记录有声样本哈希、输出文本和错误，确认同一站点权限拒绝前后状态；用 Windows 隐私活动和浏览器媒体诊断额外观察物理输入。浏览器启用 Live Translate 的实验应另记，因为可能上传字幕。

```powershell
node research/speech-s11/run.mjs tests/.tmp/s11/chrome-real tests/.tmp/s1/corpus3 tests/.tmp/s11/result.json denied install
node research/speech-s11/run.mjs tests/.tmp/s11/chrome-real tests/.tmp/s1/corpus3 tests/.tmp/s11/all.json denied all
python -B research/speech-s11/score.py tests/.tmp/s1/corpus3/corpus.json tests/.tmp/s11/all.json
```

每语言三条均产出有效结果且完成输入才给同语料汇总。runner 支持 `local-only`、`cloud-only`、`2x`；`granted` 作为权限对照。手工用保存的 JSON 检查文件首尾、静音、取消和收尾。当前原型报告文件保存到本机，未来才用经认证 loopback API 交还 LiveMemory。没有结果的用例保留错误和耗时。

### 免费服务、时轴和长任务

- Chrome 云端无需在网页上填写账号、Key、开发者身份或支付信息。是否成功免费调用须以实际匿名结果为准。它属于随浏览器提供的在线功能，与 Google Cloud 计费 API 分开。未找到针对第三方文件批量转录的明确日/月配额、频率/连续次数、地区、单次时限或长期供应保证。公开支持文件音轨是技术证据，不能推定服务承诺覆盖每天多场四小时直播。隐私说明与 Chromium 实现只支持确认云端音频可能离开设备，保留期限、数据处理条件须在正式集成前核查。[Chrome 隐私白皮书](https://www.google.com/chrome/privacy/whitepaper.html) · [Google 隐私权政策](https://policies.google.com/privacy)
- 补充候选 Speechmatics 提供带时间信息的异步文件 Batch API，需要账号和 API Key。Melia 公告列 10 小时/月免费，正常每天一场四小时就会超过这个量级。需按当前账户门户、模型、地域及条款确认免费计量、超额和数据留存，未开户、未调用。[Batch 快速开始](https://docs.speechmatics.com/speech-to-text/batch/quickstart) · [Melia 公告](https://www.speechmatics.com/company/articles-and-news/introducing-melia-multilingual-speech-to-text-model) · [服务条款](https://www.speechmatics.com/legal/terms-of-service)
- Web Speech 标准结果基线只有 final 标志和候选文字、置信度，原始音频起止正在另行提案。异步事件到达时间只作诊断。建议每段记录验证过的媒体起止与来源锚，保存片段级精度，短片段配合 VAD 并保留缺口；词/句级对齐只有引擎提供并通过精度验证时才使用。测 15/30/60 秒窗、静音边界和 PTS 重置，权衡上下文丢失、请求数量及联合分析误差。[Web Speech 时标提案](https://github.com/WebAudio/web-speech-api/blob/main/explainers/speech-recognition-result-timestamps.md)
- Web Audio 的实时 track 随 AudioContext 时钟运行。1× 处理四小时源文件预计至少约四小时，实际还含切分和尾部等待。2× 改变音高与音速，需以同语料验证，AudioWorklet 不保证引擎接受快于实时的输入。计费服务流量与任务耗时须独立测量。16 kHz 单声道 PCM16 理论源数据 115.2 MB/h，不能当成 Google 实际上传量。
- 识别对象属于页面，关闭浏览器或标签会失去运行对象，开发实现不承诺在此后继续。后台标签、最小化、休眠、崩溃、连续运行和政策更新须逐项验收。用稳定源 ID、分段位置、音频摘要、语言、模式及引擎版本作为任务复用键，成功段及时写持久存储，异常重试仅缺失段。每段超时及取消释放所有 track。不在拒绝访问或疑似限流时持续重启。禁网、主动结束、超时、服务限流及恢复各设独立试验。当前原型不具备持久队列。
- S2 只做独立采集、压缩音轨和媒体时钟验证，等待本轮汇报及用户确认。S3 保存来源时间锚、缺口及 `timestamp_precision`。S4 再从已通过门禁的引擎确定调度与取消契约，S5 如增加浏览器方案才加入语言、模式、包状态、传输确认和进度提示。S6 联合窗口用片段范围与不确定度，S7 平台录制门禁维持独立，S8 本地补录共用音频入口和源 ID，S9 保存证据精度与修订，S10 增加干净 Windows、不同浏览器/版本、断网、缺包、浏览器关闭及配额回归。Whisper 后续保留扩大中日英语料、Small、资源允许下 Medium 或更高、真实噪声、小时级音频、时标、干净 Windows、GPU 验证，均可独立于 S2 推进。
- S4 可对照既有 S1 JSON，统一 `session_id`、`segment_id`、`audio_source_id`、媒体起止、精度、语言、原文、Provider、模型、处理模式及诊断元数据。Chrome 模型未知时留空。能力声明区分浏览器依赖、网络、账号、包、配额、时标精度、速度、CPU/GPU、语言、取消和恢复。首个正式引擎只需共享结果契约，等有第二个经过验证的引擎再抽取 Provider 接口。

### 本机实测与选型

**文件音轨有实测证据，完整硬件门禁待补。** Chrome 154 无账户、API Key、开发者注册、信用卡或单独付费步骤，匿名云端从本地 FLEURS 文件识别出中、日语。HTTPS 证书无需配置，`127.0.0.1` 实测为 secure context。权限在调用前后均为 `denied`；音轨标签为 `MediaStreamAudioDestinationNode`，状态 `live`。中文样本 SHA-256 `a72c0b59fdba80850552af7991de07f9f4940846d2d70f0890eeb153c40f164b`，按 S1 计分 0/23 编辑。日语首条 0/45。第一个有效结果的浏览器事件分别在开始音轨后约 8.87 和 9.60 秒，属于事件延迟。结果原型属性实际只有 `length`、`isFinal`、`item`。原型只提供文件合成轨，未调用麦克风 API、未走 VB-Audio 端点或扬声器；Windows 枚举仍显示 USB 实体录音设备与 VB-Audio 已启用。对 USB 端点运行 `pnputil /disable-device` 返回 Access is denied，设备仍处于启用状态。物理设备停用后的成功对照与 OS 级设备访问监测未完成。

| 同一 S1 FLEURS 语料 | 中文 CER | 日语 CER | 英语 WER | 时间 |
| --- | ---: | ---: | ---: | --- |
| Chrome 154 云端，首轮 1×、文件结束立即 stop | 7.4%（6/81，3/3） | 13.0%（21/162，3/3） | 0/3 有效结果，缺测 | 中文 33.25 秒/RTF 1.02，日语 38.23 秒/RTF 1.02 |
| Chrome 154 云端，1×、最多 1.25 秒尾部缓冲 | 7.4%（6/81，3/3） | 11.1%（18/162，3/3） | 2/3 有效结果，成功两条 5/40（12.5%）；第三条提前 `no-speech`，全组 WER 缺测 | 中文 37.11 秒/RTF 1.14，日语 47.51 秒/RTF 1.27；英语完成两条 22.28 秒 |
| whisper.cpp base Q5_1 | 32.1% | 33.3% | 11.0% | 三语共 89.87 秒/RTF 0.89 |
| whisper.cpp tiny Q5_1 | 25.9% | 58.6% | 23.3% | 三语共 52.64 秒/RTF 0.52 |
| faster-whisper base int8 | 23.5% | 33.3% | 13.7% | 三语共 44.57 秒/RTF 0.44 |
| faster-whisper tiny int8 | 19.8% | 42.6% | 17.8% | 三语共 25.41 秒/RTF 0.25 |

Chrome 时间以提交音轨前日志到完成事件的墙钟计，排除文件解码与摘要计算。S1 是独立进程含模型加载，Chrome 是已启动浏览器；远程算力不可测。相同 N97 和 S1 计分函数，短朗读样本不能外推到直播。2× 三语各一条，音轨实际用 5.2–5.3 秒输完，6.67–6.75 秒结束，三条均出现空 final。当前不推荐以 Web Audio 2× 提高转录吞吐。实时进程树 25 个样本的合计工作集 614.2–634.7 MiB，30.64 秒内 Chrome CPU 计数增加 2.625 核秒（平均约 0.086 核）。该值含基础浏览器、网络和共享页重复计数，不能与 Whisper 单引擎峰值直接比较。本轮未取得同进程空闲基线差值、GPU/显存、端点流量、断网后成功文本、4 小时或全天稳定性数据。

有界面、网站权限设为 `granted` 的英语首条另测，云端和已装包本地均无 final，故授予权限也未解决稳定性。单独取消对照在三语各一条音轨开始后取消，3/3 记录 `cancel`、无 final 且下一条可启动。12 秒全零 PCM 云端英语负对照提前返回 `no-speech`、无 final。该结果不能代表带长静音的有声文件，也未验证持久化任务恢复。

**本地包。** Chrome 154 最初三语均为 `downloadable`。英语 `install()` 真正返回 true，从发起安装到返回约 23 秒，重新查询为 `available`，本机英语包文件合计 202,550,283 B、共用 SODA 33,690,754 B，均是下载后磁盘文件逻辑大小。网络实际下载字节未测。中文和日语在各 45 秒观察窗口内无安装返回，只有目录无包文件，后来查询仍为 `downloadable`。无法区分地区、传输或 Chrome 组件更新失败，按缺包报告；`processLocally=true` 返回 `language-not-supported`。用不可达代理和禁用 QUIC 的独立 Chrome 复测，中、日云端负对照立即 `network`，英文云端没有文本。英语本地仍可启动并完整送完音轨，但未产出 final，故离线文字能力未通过。代理设置仅用于此隔离进程，不等同于物理断网或系统级防火墙。未要求账户；安装权限提示和下载失败重试待普通桌面补测。

**版本及浏览器差异。** Edge 157 暴露本地相关方法，但三语本地包均 `unavailable`，本地遇 `language-not-supported`；云端中文有 `network`，日、英只返回空 final，未获得可用转录。另从官方 HTTPS 发布源下载 Chrome for Testing 158.0.8127.107（ZIP SHA-256 `d0a7815ae8a34213d3ebf1a212f012b19465d85d2d1518158e3fe27126214337`），独立进程启动退出 `0x80000003`，未建立 DevTools。当前广泛发布的普通 Chrome 158 未实测，需在已更新的 Windows 桌面复跑。Live Caption 结论来自公开接口审查。未抓取浮窗做准确率比较。

**阶段推荐。** 继续用 whisper.cpp base Q5_1 作 Windows 集成基线，保留 faster-whisper 对照。Chrome 云端保留为候选可选引擎，待完成禁用硬件、英文可靠产出、当前稳定版、长任务恢复与免费服务条件后再决定集成及默认选择。Chrome 本地暂不采用；安装英语包本身不足以证明文件识别可用。Live Caption 暂不集成。4 小时、后台最小化/休眠、崩溃恢复、长静音精度和上游限流未通过本阶段验收，后续只对满足门禁的引擎实施。S2 等用户确认。

原始隔离证据位于 `tests/.tmp/s11/`，含 `chrome-denied.json`、`chrome-all.json`、`chrome-1x-final.json`、`chrome-fast.json`、`chrome-proxy-blocked.json`、`chrome-headed-en.json`、`chrome-cancel.json`、`chrome-silence.json`、`edge-denied.json` 与 `chrome-process.csv`。公开参考语料来源与授权见本页 S1。运行报告和浏览器资料不提交。
