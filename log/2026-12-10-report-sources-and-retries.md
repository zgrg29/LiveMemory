# 2026-12-10 · 报告阅读来源与重试

主报告可在已保存的独立弹幕、语音知识和 AI 融合修订之间切换。独立阅读选择在后台刷新时保留。任务面板移动到正式报告之前，保存历史及已有恢复入口。

新版本继续使用 Schema 18。使用独立 SQLite 快照和模拟 Provider 验证。每个结构化语音及弹幕会话节点内的重试与纠错共用预算，相关边界见 AI_CONTRACT，验收记录见 TEST_PLAN。

最终 EXE Build dd92b48b9471，构建源码 9fa6dd2。Chrome 对上一轮场次的本地备份进行只读复制，在隔离副本模拟融合完成和失败。浏览器证据为 tests/.tmp/dev8-chrome-ship.log、tests/.tmp/dev8-chrome.png 和 tests/.tmp/dev8-chrome-report.png。打包验证通过同 Build ID 的独立 asInvoker 副本完成。正式 dev.7 在验收后仍在端口 47800 提供健康响应。

最终全量 1,421 通过、0 失败、2 跳过，独立单元组 965/965。首轮有三项按旧重试等待或旧界面结构与键数断言，已更新等待上限和对应的精确断言。旧版 EXE 的 SHA-256 与上轮交付一致。
