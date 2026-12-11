# v0.21.1 Windows 安全候选

- 原机 Defender 已确认隔离 v0.21.0 下载，检测为 `Trojan:Win32/Sabsik.FL.A!ml`。下载记录及处置摘要见安全审计报告。
- 固定官方 Node Windows x64 输入为 24.24.0。本机核实 OpenJS Foundation Authenticode 签名及 SHA-256，从官方归档和固定模型修订取得相同摘要的 Whisper 输入。
- 构建改用标准账户清单、独立 staging、提交源码归档及 Windows 版本资源。正式候选的版本化目录保存计算出的产物摘要及来源清单。
- 候选从 GitHub 测试预发布重新下载，SHA-256 与本机及独立重建一致。同配置的 Defender 候选扫描没有命中，Edge 出现罕见文件信誉警告，未进入 Latest。原始字节通过核心 EXE 11/11 和本地语音检查。
- 根据用户纠正恢复正式版 `requireAdministrator`，仅开发测试允许显式使用 asInvoker。Node 与供应链校验保留。Manifest 与版本资源专项测试 3/3 通过。
