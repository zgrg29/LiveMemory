# 测试计划（TEST_PLAN）

当前构建与待验范围见 [工程状态](STATUS.md)。按版本和环境归档的历史自动化、真实样本及 Windows 证据见 [测试结果](verification/TEST_RESULTS-through-0.21.4.md)。

1. 在独立数据目录运行专项测试和全量 unit/integration（覆盖六平台）。记录提交、Node、环境、日期、通过/失败/跳过。在旧基线复现已存在的环境失败。
2. 运行 `node scripts/check-docs.mjs`，核对 README 三语含义、状态和本地链接。语言门禁使用注册表和字典。
3. 语音验收覆盖已结束场次、归档限制、字幕、音轨、正规 WAV、本机识别、分段复用、双来源及译文、旧库、删除、备份与环回权限。
4. 按 [发布流程](RELEASE.md) 验证 Manifest、来源、真实隔离启动、Whisper 和归档组件。公开下载和人工 Windows 使用实际发行字节，记录扫描及信誉。分别记录真实样本、Mock、本机功能副本和人工验证。
