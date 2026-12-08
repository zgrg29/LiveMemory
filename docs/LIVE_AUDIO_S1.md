# Windows CPU 离线语音 · S1 验证

此文记录原型、可重复步骤和实际证据。直播接入与既有系统的整合设计见 [S0](LIVE_AUDIO_RESEARCH.md)。S1 工具在 [research/speech-s1](../research/speech-s1)，使用开发环境 Python 3.13。原型在独立进程中调用 FFmpeg 与识别引擎，结果仅写给定文件。发布产品继续采用 Windows SEA，原型未进入主进程或应用依赖。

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
