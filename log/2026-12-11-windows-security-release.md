# v0.21.1 Windows 安全候选

- 原机 Defender 已确认隔离 v0.21.0 下载，检测为 `Trojan:Win32/Sabsik.FL.A!ml`。下载记录及处置摘要见安全审计报告。
- 固定官方 Node Windows x64 输入为 24.24.0。本机核实 OpenJS Foundation Authenticode 签名及 SHA-256，从官方归档和固定模型修订取得相同摘要的 Whisper 输入。
- 构建改用标准账户清单、独立 staging、提交源码归档及 Windows 版本资源。正式候选的版本化目录保存计算出的产物摘要及来源清单。
