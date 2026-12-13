# Provider 模型目录

- 实现地区和凭据隔离的目录缓存，解析 Anthropic、Gemini 与百炼分页，保存配置前可使用草稿密钥查目录。
- 推荐使用官方模型资料和目录元数据。未知费率保持空白，模型切换另存配置，已有任务仍可使用原配置。
- 专项覆盖全部 Provider 与地区。真实 API Key 验收待办。结果见 [STATUS](../../../docs/STATUS.md)。
- 源码专项 78/78；Chrome 十语明暗主题 20/20；基线复现 YouTube 观众范围断言失败。
- Windows 开发包 Build `fea68bb8d009`，Manifest `requireAdministrator`，产物 `dist/LiveMemory-model-discovery.exe`。
- 完整回归 1,392 通过、1 失败、2 跳过。唯一失败为基线也可复现的 YouTube 观众范围断言。同一 Build 的记忆与翻译 EXE 检查 11/11。
- 最终 Provider EXE 隔离复测 29/29，包含模型发现、推荐、缓存、凭据和另存配置。并行运行曾出现一次环回连接中断。
