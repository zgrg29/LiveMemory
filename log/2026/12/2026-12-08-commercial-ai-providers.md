# 2026-12-08 商业 AI Provider 扩展

新增 Google Gemini、Preferred Networks / PLaMo、Sakana AI、xAI Grok 和 Mistral AI。沿用现有配置、Windows Credential Manager、模型检测、单场分析、乱序长期记忆和报告翻译路径。PLaMo 使用文档要求的 JSON Schema，并在翻译阶段使用只描述对应 ID 和译文的轻量 Schema。Namazu 关闭扩展推理，Gemini 配置有界输出预算。

日元和美元分别按各自单价估算。缓存输入单价支持预填和编辑，十语同步新增标签。阶梯价格由用户按适用档填写。Provider 请求无联网搜索或执行工具。

协议测试覆盖鉴权、混合语言输入、JSON 输出、限流、超时、错误响应、推理及截断。HTTP 能力检测覆盖五家，PLaMo 翻译测试覆盖部分失败、持久缓存与恢复。所有新增服务测试使用 Mock。未使用真实 API Key 或产生测试费用。语音采集、语音识别及直播字幕暂停。

验收结果见 STATUS 当前快照。模型及定价出处见 [Provider 兼容性](../../../docs/AI_PROVIDER_COMPATIBILITY.md)。
