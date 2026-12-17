# Windows 运行与打包（WINDOWS_RUNTIME）

## 0.23.0-dev.1 · 历史检索打包

本地未提交开发构建除跟踪的 src 文件外，仅显式纳入检索所需的新模块。检查只读 Worker、共享模块、路由和前端模块的嵌入标记。开发构建时间采用构建时钟，正式构建仍要求干净提交并采用提交时间。通过版本化 LIVEMEMORY_BUILD_OUTPUT 保留原发行文件。

直播语音 S1 已验证本机 Windows CPU 独立原型。可选引擎与权重的来源、实际测试构建和生产安全启动待办见 [S1 结果](archive/LIVE_AUDIO_S1.md)。产品打包验收依 [S10 门禁](archive/LIVE_AUDIO_RESEARCH.md#7-阶段与验收门禁)。

## 1. 交付形态

- 单一可执行文件 `LiveMemory.exe`，正式构建包含 Node.js、静态 Whisper CLI、语音模型和许可证。Windows 提供系统 UCRT。Whisper 每次使用时从已嵌入资源写入独立任务目录并核对 SHA-256。
- 首次在线获取 YouTube 归档时，从 yt-dlp 官方 GitHub Release 取得固定版本。只接收预期长度和 SHA-256 的文件，原子安装到数据目录的内容寻址缓存。启动任务时重新校验并使用隔离副本，再执行版本探测。文件缺失或损坏时重新获取。归档工具发现与 EXE 名称、所在目录、工作目录和系统 PATH 无关。
- 用户无需安装 Python、Node.js、npm、数据库或任何开发依赖。
- 正式 EXE 的 PE RT_MANIFEST 为 `requireAdministrator`。双击由 Windows 显示标准 UAC 提示，确认后以管理员权限启动。
- 安装目录可以只读；用户数据仍写入 `%LOCALAPPDATA%\LiveMemory\`（或显式指定的可写目录）。
- 环回 HTTP、Credential Manager、SQLite 及解压仍受既有认证和数据目录约束。若在 UAC 中使用另一个管理员账户，私有数据库和凭据按 Windows SID 隔离。

## 2. 启动流程（实现位置：`src/launcher/launcher.mjs`）

1. 解析参数（`--no-open`、`--port`、`--data-dir`、`--forget-data-location`、`--lang`、`--version`、`--help`、`--no-wait`、`--diagnose`、`--error-dialog`）。
2. **立即创建启动日志**（此时数据库、配置、数据目录都还不存在）：写入 `%LOCALAPPDATA%\LiveMemory\logs`，失败则逐级回退 `%TEMP%\LiveMemory-logs`、用户目录；解析出数据目录后再迁入 `<数据目录>\logs`。
3. `chcp 65001` 将控制台代码页设为 UTF-8（仅 TTY）。
4. 检查 Node ≥ 22.5 与 `node:sqlite` 可用性。
5. 解析可写数据目录（真实写探测，见 §5）：显式 `--data-dir` / `LIVE_MEMORY_DATA_DIR` → 位置记录 → 默认目录。位置记录目标必须已存在且含 `database/livememory.db`；否则报错，不创建空库。打包启动且当前默认目录无数据库时，扫描本地用户配置；恰好一个现有 LiveMemory 数据库则使用，多个则报 `DATA_DIR_AMBIGUOUS`，不猜测。创建 `config/ database/ logs/ cache/ exports/ backups/ runtime/ secrets/`。
6. 控制台语言：默认 **English**；只有 `--lang zh-CN|ja|en` 覆盖。`config/settings.json` 的网页语言偏好不再影响控制台；配置损坏或不可读不阻塞启动。
7. 获取单实例锁：`runtime/instance.lock`（PID + `runtime.json` + `/api/health` 校验；陈旧锁自动接管）。不存在管理员检查步骤。
8. 启动服务：绑定 `127.0.0.1`，端口 47800 → +1…+9 → 系统分配。`startServer` 为本进程生成随机的会话凭证，打开控制台时签发短效启动凭证（只在内存中）。
9. 服务就绪后写 `runtime/runtime.json`（pid/port/url/version，**不含 token**），打印状态，打开 `服务 URL + #lm_bootstrap=<一次性 token>`。浏览器用该 fragment 换取 `HttpOnly; SameSite=Strict` 会话 Cookie；普通 URL 本身不带凭据。
10. 等待信号；收到 SIGINT/SIGTERM 后：停止适配器 → 关闭 SSE → 关闭 HTTP → WAL checkpoint → 关闭数据库 → 删除 runtime 文件。Windows 关闭命令行窗口会直接终止进程，下次启动按崩溃恢复处理。

**每一步都记录到启动日志**（步骤名、ok/失败、错误码、路径）。任何一步失败：

1. 写 `<数据目录>\runtime\last-error.json` 与 `<日志目录>\startup-error.json`；
2. 控制台打印三语错误：原因、失败步骤、错误码、数据目录、**日志文件完整路径**、可选的 `--data-dir` 提示；
3. 交互式控制台等待按键（`--no-wait` 或重定向输出时跳过）；
4. 没有控制台时可用 `--error-dialog` 弹出系统错误框；
5. 以退出码 1 结束。

**不会再出现「闪退但没有任何提示」**。若 Windows 在进入程序之前就阻止运行（映像损坏、SmartScreen、策略拦截），进程没有机会输出，只能由系统提示；这是明确边界。


## 3. 命令行窗口

有意的产品要求：保留可见控制台。

显示内容（三语）：

- 软件名与版本
- 启动状态（环境检查、启动成功）
- 数据目录
- 本地访问地址
- 日志目录
- 直播连接状态
- 主要错误提示
- 退出方式（Ctrl+C）

**不显示原始弹幕**；详细日志写入 `logs/livememory-YYYY-MM-DD.log`（JSONL、脱敏、按大小轮转）。

### UTF-8 与字体

- Node 输出 UTF-8 字节；控制台通过 `chcp 65001` 解码。
- 已验证中文/日文字节正确输出；若使用旧版控制台的非 Unicode 位图字体，仍可能出现方框，建议使用 Windows Terminal 或默认 TrueType 字体（Consolas/微软雅黑）。
- 该设置只影响显示，不影响日志与数据编码。

## 4. 数据目录

```text
%LOCALAPPDATA%\LiveMemory\
├── app\<hash>\         EXE 解压的应用资源（仅 EXE 运行）
├── config\settings.json
├── database\livememory.db (+ -wal/-shm)
├── logs\
├── cache\
├── exports\            分析包
├── backups\            恢复前安全快照 / 清空/出厂保留
├── runtime\            instance.lock / runtime.json / last-error.json / restore-journal.json
└── data-location.json  数据目录位置记录（自定义目录时仍保存在这里）

%LOCALAPPDATA%\LiveMemory-Backups\   删除前的数据库应急快照（数据目录之外）
```

解析顺序：`--data-dir` → `LIVE_MEMORY_DATA_DIR` → `%LOCALAPPDATA%\LiveMemory` → `%APPDATA%\LiveMemory` → 用户目录。
显式指定但不可写时**直接报错**，不会静默换目录。

### 4.1 启动位置记录（v0.4.0）

数据可以移动到其他磁盘。启动器用独立于数据库的位置记录找到它：

```text
%LOCALAPPDATA%\LiveMemory\data-location.json     （主）
%APPDATA%\LiveMemory\data-location.json          （镜像，主损坏/缺失时读取）
{ "version": 1, "dataDir": "D:\\LiveMemoryData", "updatedAt": "…" }
```

- 位置记录只含路径，不含数据库内容或凭据；原子写。
- 位置目标已存在且包含 `database/livememory.db` 时才使用。
- 目标缺失、被断开或没有数据库时：
  - 显示“已保存的数据目录当前不可用”、实际路径、位置记录文件与日志路径；
  - 提供 `--data-dir <路径>` 与 `--forget-data-location`；
  - **不会回退到默认目录并创建空数据库**。
- `--data-dir` / `LIVE_MEMORY_DATA_DIR` 仍优先于位置记录，便于临时排查；它们不会自动改写位置记录。

### 4.2 跨管理员账户、requireAdministrator 与 AI 凭据（2026-11-18 调查 / 2026-11-18 修复）

`requireAdministrator` 只表示 Windows 会显示 UAC；**不保证进程仍运行在双击它的那个账户下**。
如果标准用户在 UAC 中输入了另一个管理员账户的凭据（over-the-shoulder elevation），进程的
`%LOCALAPPDATA%` / `%USERPROFILE%` 属于那个管理员账户，默认数据目录也随之改变。

当前实现的事实与边界：

- 打包启动时，如果当前账户的默认目录没有数据库，启动器扫描
  `C:\Users\<name>\AppData\Local|Roaming\LiveMemory\database\livememory.db`：
  **恰好一个**现有数据库时使用它；**多个**时报 `DATA_DIR_AMBIGUOUS`，不猜测；没有则新建。
- `data-location.json` 位于当前账户的 `%LOCALAPPDATA%` / `%APPDATA%`，**不会跨账户共享**；
  换一个管理员账户启动时可能看不到原位置记录，只能依赖上面的 profile 扫描。
- **AI Provider API Key 不再写入数据目录**。生产环境使用 Windows Credential Manager：
  - 每个 `credentialReference` 对应一个 Generic Credential，target 形如
    `LiveMemory/ai-provider/v1/aicred_<random>`；target 不含 Provider 名或 Key。
  - 底层是 Windows DPAPI，按当前 Windows 用户 SID 隔离；同账户的普通/提升进程共享同一 vault。
  - 使用 `CRED_PERSIST_LOCAL_MACHINE`，Windows 重启后保留；不随 Microsoft 账户漫游。
  - 单条 Key 超过 Win32 2560 字节上限时，按 2400 字节分块保存；旧块在更新/删除时清理。
  - Node 没有内置 FFI，所以通过固定 Windows PowerShell 脚本 + 内嵌 C# P/Invoke 调用
    `CredWriteW` / `CredReadW` / `CredDeleteW`。Key 只通过 stdin 传递；不进入命令行参数、
    环境变量或临时明文文件。PowerShell 的 Add-Type 编译器临时目录使用
    `<数据目录>\cache\`（应用已证明可写），避免受限账户对 `%TEMP%` 的 ACL 差异。
- **旧数据自动迁移**：启动时读取 `secrets/ai-keys.json`。可读的 Key 会逐个写入 Credential
  Manager，并**读回校验**；只有全部引用的 Key 校验成功才写 `secrets/ai-keys.migration.json`
  标记。旧文件**不删除、不改名、不覆盖**。迁移失败或旧文件损坏不会阻止新 Key 保存；下次启动
  会重试。旧 Key 在新后端暂时不可读时，仍可从旧的 AES 文件只读回退。
- **账户隔离**：Credential Manager 属于当前 SID。跨管理员账户 over-the-shoulder 启动时，
  另一个账户看不到原账户的 Key；LiveMemory **不会**读取其他用户的 vault，也不会修改其他账户
  文件的 ACL。原账户的旧 AES 文件同样受 ACL 限制。需要在新账户中重新输入 Key 是 Windows
  账户隔离的结果，不是配置损坏。
- 应用运行时会占用数据库/WAL；在资源管理器里手动删除 `config/ai-providers.json` 或
  `secrets/` 可能得到 `EBUSY`/`EPERM`，这不是 API 配置格式错误。不要为了修复保存错误先删除
  `secrets/` 或整个数据目录。
- **Credential Manager 不可用**（PowerShell 被安全策略禁用、ConstrainedLanguage 模式、
  非交互/无登录会话、非 Windows 运行时）：保存返回
  `AI_PROVIDER_CREDENTIAL_BACKEND_UNAVAILABLE`（HTTP 503），不会写入明文、不会显示成功。
  用户可以直接重试或重新输入 Key；旧配置不会被删除。访问被 Windows 拒绝时返回
  `AI_PROVIDER_CREDENTIAL_ACCESS_DENIED`；其他写入失败返回
  `AI_PROVIDER_CREDENTIAL_WRITE_FAILED`。错误详情只含稳定码、后端类型与 Win32 错误码，
  不含 Key。
- 启动日志新增 `data-dir.identity`，记录 `currentUser`、`userProfile`、`localAppData`、
  `dataDir`、`source` 与 `crossProfile`（是否复用了另一个本地用户配置的数据库）。这些字段
  只有路径和账户名，不含 API Key、Cookie 或聊天内容。
- 手动清理的正确顺序：先完全退出 LiveMemory（包括其他窗口），再用**创建数据目录的同一个
  Windows 账户**删除；或使用设置页的备份/迁移/重置流程。

## 5. 权限

- v0.21.1 的发布清单为 `requireAdministrator`，权限失败由启动器按路径报告。
- 提权**不放宽**任何安全或数据规则：本地 API 仍要求会话 Cookie，Origin/Host/SSE 校验、API Key 与凭据保护、数据目录校验、迁移 staging/回滚、删除范围与备份/恢复完整性检查全部保持不变。管理员权限不是 API 的授权边界。
- 历史上 UAC 可能把 `requireAdministrator` 进程切换到另一个管理员账号；应用保留“扫描本地用户配置、恰好一个现有数据库才使用，多个则拒绝猜测”的保守逻辑，避免旧数据被误判为新库。这也是本轮用户遇到 Bootstrap 失败后选择恢复提权的直接原因。
- 不写注册表、不写 `Program Files`、不写 EXE 所在目录。
- **可写性探测是真实写探测**：`src/shared/write-probe.mjs` 依次执行「创建目录 → 创建文件 → 写入 → 读回 → 删除」，失败时返回具体步骤和 Windows 错误码（`EPERM`/`EACCES`/`ENOSPC`…）。Windows 上 `fs.accessSync(dir, W_OK)` 只检查存在，不能作为权限判断，已移除。
- 目录解析顺序：
  1. `--data-dir` / `LIVE_MEMORY_DATA_DIR`：**显式要求**，不可写即报错，不静默换目录；
  2. `LIVE_MEMORY_DEFAULT_DATA_DIR`（EXE 的默认目录）：只是**偏好**；
  3. `%LOCALAPPDATA%\LiveMemory`；
  4. `%APPDATA%\LiveMemory`；
  5. 用户目录；
  6. `%TEMP%\LiveMemory`（最后兜底；Windows 会清理它，只用于「至少能启动并说明原因」）。
- 发生回退时控制台打印 `提示: 默认数据目录不可写入，已改用 …`，用户能看到实际路径。
- 数据目录不可写时：显示本地化错误、路径、错误码、失败步骤与 `--data-dir` 替代方案，不要求管理员身份。
- 启动失败时的日志回退顺序：`<数据目录>\logs` → `%TEMP%\LiveMemory-logs` → `~/.livememory-logs`；控制台会打印实际使用的日志文件。

## 5.1 运行中修改数据目录（v0.4.0）

设置页的“修改存储位置”通过本地 API 完成；普通浏览器无法取得任意绝对目录，因此原生选择器由本地服务调用固定 PowerShell + WinForms 脚本（不经 shell）。

迁移流程：

1. 服务端校验：未在记录、路径绝对、非 UNC/系统目录/嵌套、目标无 LiveMemory 数据、空间足够、云同步/临时/长路径 warning；
2. 停止适配器 → `wal_checkpoint(TRUNCATE)` → 关闭 SQLite；
3. 复制受管目录到目标卷 staging；`PRAGMA integrity_check`、表计数、schema 版本、配置/凭据/导出文件 SHA-256；
4. 移入目标根目录；重建设置/数据库/平台服务；再次核对表计数；
5. 转移单实例锁（释放旧锁、建立新锁、写目标 `runtime.json`），更新位置记录；
6. 同一 HTTP 端口继续服务；旧目录**不删除**。

失败（权限、复制中断、校验失败、锁占用）回滚为原目录运行时，原数据保持。维护期间 API 返回 503（relocation/clear/health/status 除外）。

恢复出厂/清空数据后的数据库快照默认位于：

```text
%LOCALAPPDATA%\LiveMemory-Backups\livememory-database-YYYYMMDD-HHmmss-SSS.db
```

可用 `LIVE_MEMORY_BACKUP_DIR` 覆盖；它位于数据目录之外，避免“先删目录再删备份”。

## 5.2 备份与恢复（RC0 P0-2）

- `.livememory` 默认保存到 `%LOCALAPPDATA%\LiveMemory-Backups\`；Windows 原生“另存为/打开”对话框由固定 PowerShell + WinForms 脚本调用，路径只以 base64 传入，不经 shell、不拼接命令。对话框不可用时可在设置页高级入口手动输入路径。
- 创建备份：`VACUUM INTO` → 校验 → 临时文件 → 再次校验 → 原子改名；写入中的 `.db`/`-wal` 从不直接复制。覆盖已有文件需要界面二次确认。
- 恢复：先完整验证，再冻结写入、停止采集与 AI、关闭数据库、保存 `backups/pre-restore-*.db`，然后在 `runtime/restore-*` 暂存、迁移、校验，最后在同一卷内两次原子改名。成功后 `buildRuntime()` 重新打开新库；失败自动回滚。
- `runtime/restore-journal.json` 是崩溃恢复协议：下一次启动在打开数据库之前根据阶段与文件 SHA-256 回滚或提交。Windows 关闭命令窗口/强制结束进程后不会留下“半套数据”。
- 恢复期间所有其他写 API 返回 503；未认证请求仍为 401；job 进度端点可读。恢复成功不要求重启 EXE，但界面会强制重新加载控制台。
- 备份业务本身不需要额外提权：备份目录、临时文件、`VACUUM INTO`、原生文件对话框、恢复改名都在当前用户可写目录内完成。恢复后 `secrets/` 为空，需要用户重新登录 Bilibili/填写 API Key。

## 6. 单实例与重复启动

- 锁文件按数据目录隔离；不同数据目录可并存（用于测试/多账号场景）。
- 第二次启动时，只有「锁中 PID 存活 + `runtime.json` 一致 + `/api/health` 回应 LiveMemory」三者同时成立，才打印「已在运行」、打开该地址并以 0 退出。
- PID 被复用、进程已死、端口被其他服务占用、进程无响应 → 视为陈旧锁并接管，而不是打印一个失效地址后退出。
- 接管前若旧锁文件无法删除（ACL/占用），给出本地化错误与日志位置，而不是闪退。
- 注意：同一 EXE 的不同数据目录可同时运行，这是有意设计（测试隔离）。

## 7. 浏览器与生命周期

| 事件 | 行为 |
| --- | --- |
| 关闭浏览器 | 不停止记录；命令行继续运行 |
| 刷新页面 | 重新加载 SPA，SSE 重连，状态从 API 恢复 |
| 关闭命令行窗口 | 进程终止（Windows 行为）；下次启动把遗留 `live` 场次标记 `interrupted` |
| 重复双击 EXE | 不重复启动，打开已有控制台 |
| 服务异常退出 | 进程退出；数据库 WAL 保证一致性，下次启动恢复 |
| Windows 关机 | 由系统终止进程；同样依赖启动时恢复 |
| Ctrl+C | 优雅退出并打印“已安全退出” |

**浏览器无法自动打开**时：打印可复制的本地地址，程序继续运行。

## 8. EXE 打包方案

### 8.1 技术选择

Node SEA（Single Executable Application）+ postject 注入。

理由：
- 应用零运行时依赖；
- SQLite 是 Node 内置 `node:sqlite`，无需原生编译；
- 不必引入 electron-builder / pkg / nexe 等重型工具；
- 直接复用官方 `node.exe`，运行时行为可预期。

### 8.2 构建步骤（`scripts/build-windows.mjs`）

1. 校验 Windows x64。
2. 下载 postject 固定版本 tarball，校验 SHA-256 后解压（构建期依赖，不进入产品）。
3. 固定并验证官方 Windows x64 Node 输入摘要。注入前写入产品版本资源及 `requireAdministrator`，注入后验证最终清单。正式构建从 Git 提交归档取源码，将来源清单与 SHA-256 输出到版本化目录。
4. 遍历 `src/`，生成 `manifest.json`（文件列表 + 内容哈希 + 版本）。
5. 生成 `sea-config.json`（assets + bootstrap），运行 `node --experimental-sea-config` 生成 blob。
6. 复制当前 `node.exe`，将 PE Subsystem 改为 `IMAGE_SUBSYSTEM_WINDOWS_CUI`（3，可见控制台）。
7. 清除 Authenticode 证书表与签名（postject 要求）。
8. 注入 `NODE_SEA_BLOB`。
9. 复制 `LICENSE`、`README.md` 到 `dist/`。

### 8.3 运行期解压（`scripts/sea-bootstrap.cjs`）

- 读取内嵌资源 → 解压到 `<默认数据目录>\app\<hash>\`；默认目录不可写时回退 `<LOCALAPPDATA>\Temp\LiveMemory-app\<hash>\`、`%TEMP%\LiveMemory-app\<hash>\`。
- **先写入 `*.staging-<pid>` 目录**，写入全部文件与 `.livememory-app.json` 标记后再原子 `rename` 到目标位置；失败会清理临时目录，不会留下半套资源。
- 已有标记且 hash、文件数、文件都存在时直接复用，**不再每次启动重写 64 个文件**（减少杀毒软件/索引器干扰与启动时间）。
- 解压失败会逐级回退，并记录每一步的路径与错误码。
- 之后设置 `LIVE_MEMORY_APP_ROOT`（应用文件位置）、`LIVE_MEMORY_DEFAULT_DATA_DIR`（数据目录偏好），再调用启动器。
- bootstrap 自身失败时：写 `bootstrap-YYYY-MM-DD.log` 与 `startup-error.json`，三语提示 + 交互式等待按键（或 `--error-dialog`），不会静默退出。
- 资源哈希变化会生成新目录；旧目录可在升级时清理（M8）。


## 9. 已验证 / 未验证（v0.8.1 历史记录）

> 本节保留 v0.8.1 的历史证据。它描述的 `requireAdministrator`、UAC 与 asInvoker 副本流程先后被
> RC0 P0-5（`asInvoker`）和 §13（恢复 `requireAdministrator`）取代；当前发布形态与验收见 §13。

已验证（本机，2026-11-10）：

- 构建成功，PE 子系统 = 3（Console）。
- 本轮构建：**90.7 MB，119 个资源文件，SHA-256 `62f03b290d98652b6db93eaa491a24b68bdcff4338c31bca779cda78b0f6a409`**。
- **本机执行限制**：最终哈希在 2026-11-10 11:30 后被执行主机的 Device Guard 策略拦截
  （`blocked by your organization's Device Guard policy`）。同一策略下 `23a040...` 旧构建仍可执行；
  最终哈希为新建未签名二进制，本机无法启动。静态校验通过（manifest/版本/资源哈希/迁移字符串），
  但**不能声称最终哈希 EXE 已在本机启动验收**；需在无该策略的机器、签名或加入允许列表后复验。
- **PE Manifest 实测**：`scripts/pe-manifest.mjs` 读取最终 `RT_MANIFEST`，level=`requireAdministrator`，Manifest 773 bytes。
- **以下功能场景均为同源 `23a040...` 构建实测**；最终哈希受 Device Guard 限制，未执行。
- 非提升进程启动同源构建：`spawnSync` 返回 `EACCES`，说明 Windows 在程序代码执行前拒绝启动（Manifest 生效）。
- `scripts/verify-exe.mjs`：**manifest 检查 + 9 个功能场景 = 10/10 通过**；由于当前会话不是管理员，功能场景使用同一二进制的临时 `asInvoker` 副本，并明确打印该事实。若在管理员会话运行，则直接使用最终 EXE。
- 管理员检查消息：asInvoker EXE 副本在未设置 `LIVE_MEMORY_SKIP_ADMIN_CHECK` 时，`--lang zh-CN/ja/en` 分别打印对应“需要管理员权限”消息并以 1 退出（真实 EXE 启动器代码路径）。
- `LiveMemory.exe --version`（asInvoker 副本）→ `LiveMemory 0.8.1`。
- 默认无 `--lang` 的 asInvoker EXE 控制台输出英文；`--lang zh-CN`/`ja` 仍可切换。
- 全新数据目录启动确认 SQLite schema=9、新增 `sessions.platform_status` 等生命周期列存在。
- **打包 EXE AI 往返 UI**：`scripts/verify-exe-ai.mjs` 使用真实 schema 7 数据库启动 `dist/LiveMemory.exe` 的 asInvoker 副本，14/14 通过——v7→v9 升级、UI 创建 3 批任务、粘贴导入 3 个批次、版本记录、汇总包、最终报告、证据来自 EXE 数据库、重启后任务/结果/报告/4 个包文件保持。
- **打包 EXE 历史管理 UI**：`scripts/verify-exe-history.mjs` 使用真实 schema 6 数据库，19/19 通过——v6→v9 升级、历史保留、观众搜索、归档、包含归档、启动模拟直播并从历史列表停止、永久删除、共享观众聚合、重启后归档保持与删除不复活。
- **打包 EXE 生命周期 UI**：`scripts/verify-live-status-ui.mjs` 使用真实 schema 9 数据库与 `dist/LiveMemory.exe` 的 asInvoker 副本，21/21 通过——已下播不再显示绿色 Live、未知结束时间明确标 Unknown、自动下播/手动停止详情、时长固定、中文文案、390px 黑暗主题无横向溢出。
- `/api/youtube/status` 只含 `mode=web`、`capabilities.requiresApiKey/Login/Cookie=false` 与 30 天保留策略；`/api/youtube/login/status` 返回 404；PATCH `youtubeCaptureMode` 返回 400。
- 真实多场：EXE asInvoker 副本附加 3 场真实直播（2 YouTube + Bilibili），3/3 connected，停止一场后 2 场仍 connected；详见 STATUS §4 / TEST_PLAN §13.3（v0.6.0 历史结果）。
- 默认数据目录不可写时回退 `%TEMP%\LiveMemory` 并启动；不可写目录：退出码 1、三语提示、失败步骤、错误码（`EPERM`）、启动日志与 `startup-error.json`。
- 第二实例、强杀恢复、端口顺延、解压复用、跨目录运行均通过。

未验证：

- **真实 AI 服务文件往返**：M6 只验证了 Schema 合法合成结果，未调用任何真实 AI。
- **真实 UAC 交互**：当前进程为 Low Mandatory Level，无法点击“是”。最终 EXE 只验证了 Manifest 内容与非提升启动被拒绝；管理员批准后的完整启动、文件夹选择、迁移、SQLite 写入需要在真实桌面复核。
- **真实文件夹选择器点击/取消/选择**：无交互桌面；已用 PowerShell 启动探测（修复后为 `PICKER_TIMEOUT`，不再 EPERM）与假进程单元测试覆盖逻辑，但没有人工操作。
- **真实 UAC 后的多场运行**：本轮 EXE 多场验证使用临时 asInvoker 副本，不是最终 requireAdministrator 进程。
- 干净 Windows 10/11 虚拟机（无 Node、无开发环境）。
- 只读安装目录（`Program Files`）下的实际安装形态。
- 杀毒软件误报、代码签名。
- 真实 Ctrl+C 关闭与 Windows 关机流程；双屏/高 DPI 控制台字体。

**边界**：UAC 拒绝发生在程序启动前，Windows 终止执行；EXE 内部无法捕获并显示自定义提示。非权限错误（端口、数据库、磁盘断开）仍按各自错误路径显示，不会统一伪装成权限错误。

## 10. 发布与升级（M8）

- 版本号写入 `package.json` 与 `src/shared/app-info.mjs`，二者必须一致（可加测试）。
- 发布包（当前形态）：`LiveMemory.exe` + `SHA256SUMS.txt`；早期版本曾使用 `LiveMemory-vX.Y.Z-windows-x64.zip`。
- 升级：替换 EXE；数据目录不变；schema 迁移自动执行；旧 `app\<hash>` 目录可清理。
- 发布 EXE 必须在新构建中重新验证 `requireAdministrator` Manifest、UAC 行为与本地 API 会话认证；不能只沿用旧 EXE 的结论。
- 权限变化不改变“数据目录优先、位置记录、迁移 staging/回滚、清空范围”规则。
- 回滚：保留上一版本 EXE 与升级前数据库备份（M5 备份机制）。

## 11. 构建标识与解压缓存（v0.13.2）

版本号（0.13.1/0.13.2）不能证明实际运行的代码，因为同一版本可能有多次构建。现在每个构建有独立标识：

- `buildId = <commit7>.<sourceHash8>`；`sourceHash` 覆盖全部 `src/**` 与 `scripts/sea-bootstrap.cjs`。
- 构建产物 `build-info.json` 随 assets 打包；manifest 还包含 commit、builtAt、assetHash 与每个文件的 SHA-256。
- bootstrap 在复用 `%LOCALAPPDATA%\LiveMemory\app\<assetHash>` 之前逐文件校验；不一致记录 `app-root.stale`、删除目录并重新解压；解压到 staging 后再校验一次，通过才 rename。
- 启动日志 `startup.begin`/`launcher.start`、控制台 `--version`、设置页关于、`/api/health`、`/api/bootstrap`、`/api/status` 都返回 buildId/commit；`build.identity` 记录 `filesVerified`。
- 对照方法：设置页关于的 Build ID 必须等于构建输出；旧 EXE 会显示旧 buildId（或 `dev-<commit>`），不能只看版本号。
- 仍未验证：真实 UAC 双击与提升后的出站请求；本机以同一二进制的 asInvoker 临时副本启动验证了 buildId、HTTP 与缓存复用。

## 12. RC0 P0-5：本地 API 会话认证（2026-11-14，Manifest 部分已被 §13 取代）

> 本节保留 P0-5 的认证设计与证据。其中“发布 EXE 改为 asInvoker”的 Manifest 决定已被 §13（RC0-ADMIN-MANIFEST）取代；认证、Origin/Host/SSE 校验与凭据保护继续有效，且不因提权而放宽。

### 12.1 为什么撤销管理员权限

- 逐项审计确认日常功能没有管理员依赖：数据目录在 `%LOCALAPPDATA%`（或用户显式指定的可写目录），SQLite 为 Node 内置模块，文件夹选择器使用普通 PowerShell + WinForms，HTTP 只绑定 `127.0.0.1`，出站请求是普通用户网络访问，SEA 资源解压与单实例锁都在用户目录。
- 管理员权限反而放大了 P0-5 的本地 API 风险：任意本机进程调用 `/api/*` 时继承提升后的令牌。因此本轮先建立 API 认证，再把发布 EXE 改为 `asInvoker`，而不是用认证为管理员权限“补一层形式”。
- 构建脚本在注入前后都断言 RT_MANIFEST 为 `asInvoker`；最终 EXE 由 `scripts/verify-p0-5-exe.mjs` 与 `scripts/verify-exe.mjs` 读取确认。
- 旧版留下的数据目录与凭据不需要迁移；同一 Windows 用户 SID 仍拥有原文件。历史跨管理员账号产生的数据目录由现有 profile 扫描逻辑保守处理。

### 12.2 会话认证流程

```text
launcher start
  └─ startServer() 生成 256-bit bootstrap token + session token（仅内存）
       ├─ runtime/runtime.json 只写 plain URL
       └─ 打开 http://127.0.0.1:<port>/#lm_bootstrap=<one-time>
browser
  └─ js/auth.js 读取 fragment
       └─ POST /api/auth/session {token}
            └─ Set-Cookie: lm_session=...（浏览器会话）和 lm_remember=...（最多 400 天）
                 └─ history.replaceState 移除 fragment
所有 /api/*（除 health/auth）要求该 Cookie；SSE 同样要求。
server restart → 实例内所有会话和启动凭证作废；旧 Cookie/旧 URL 均 401。
```

- bootstrap token 一次性、5 分钟过期；不存在返回 token 的端点。
- 服务端会话随进程存活，无固定或空闲到期。服务重启立即失效。Cookie 被浏览器清理后，用同一 Windows 账户再次运行同版本 EXE，可打开新的授权链接，现有实例和记录继续运行。
- 保护接口认证失败使用 `401 AUTH_REQUIRED`。Host/Origin 拒绝使用 403。日志只记录分类，并按原因限频。
- 详细威胁模型、防御边界与残余风险见 `docs/PRIVACY_SECURITY.md` §31 和 `docs/ARCHITECTURE.md` §1.9。

### 12.3 本轮 EXE 证据

- 构建：`dist/LiveMemory.exe`，buildId `75588ba16aec`，SHA-256 `d3d1ddc1d1b207cd72bb6c6e03a3a07216885a3e2a53ca3bf9f1a5cb48a558ae`，96,436,224 bytes，177 assets，RT_MANIFEST `asInvoker`（2026-11-14）。
- `scripts/verify-p0-5-exe.mjs`：**12/12**。正式 EXE 在 Low Mandatory Level 会话直接启动（无 UAC）；未认证读/写/危险操作/SSE 全部 401；伪造 Origin、`Origin:null`、恶意 Host 403；fragment token 换取 Cookie；认证后 bootstrap/status/settings/simulate/SSE/stop 全部成功；token 不进入 runtime.json 与日志；重启后旧 Cookie/token 401、新 URL 可用且数据保留。
- `scripts/verify-exe.mjs`：**10/10**（asInvoker manifest、全新数据目录、重启、硬杀恢复、端口顺延、单实例、不可写目录、异目录运行、解压复用、CLI 三语）。
- **未验证**：真实浏览器点击/自动打开、真实 Ctrl+C 或关闭命令行窗口的优雅退出、真实桌面 UAC（asInvoker 已不需要 UAC）。这些列为本轮用户待验收项。

## 13. RC0-ADMIN-MANIFEST：恢复双击自动请求管理员权限（2026-11-14）

### 13.1 决定与原因

用户在实际电脑上双击上一版（`asInvoker`）EXE 时无法启动，失败步骤为 `Bootstrap`，详细信息为
`No writable application folder`。用户明确决定：**不再调查目录权限或修改 Bootstrap 目录选择策略，
而是让正式 EXE 每次启动自动请求管理员权限。**

- 正式 `LiveMemory.exe` 的 PE `RT_MANIFEST` 改为 **`requireAdministrator`**。
- 双击时由 Windows 自动显示标准 UAC 确认；同意后以管理员权限启动。
- 不要求用户右键选择“以管理员身份运行”；不关闭、不绕过 UAC；用户拒绝时由 Windows 正常取消启动。
- **未修改** Bootstrap 目录选择逻辑、启动器目录解析、数据目录迁移、AI、直播采集、长期画像、
  Provider、备份恢复或任何业务功能。
- 版本仍为 **0.13.2**；数据库 schema 16、结果 Schema 1.3.0、提示词 v13.2 均未变。

### 13.2 安全机制保持不变

提权只改变进程令牌，不改变以下规则：

- 除 `/api/health`、`/api/auth/status`、`/api/auth/session` 外，所有 `/api/*`（含 SSE）仍要求启动器建立的随机会话 Cookie；
- 一次性 Bootstrap token 仍只放在 URL fragment，换取 `HttpOnly; SameSite=Strict` Cookie 后从地址栏移除；
- 全方法 Origin 同源校验、`Origin:null` 拒绝、跨站 `Sec-Fetch-Site` 拒绝、Host 严格校验继续生效；
- API Key 仍只进入受保护的本机凭据存储（v0.19 起为 Windows Credential Manager；旧 AES 文件仅迁移/只读回退），不进入配置 JSON、日志、备份或 HTML；
- 备份格式、恢复 journal、ZIP/路径/大小/CRC 校验、删除范围与数据目录迁移保护均未放宽；
- 管理员权限**不是** API 授权边界：能访问监听的进程仍需有效会话 Cookie。

### 13.3 构建与自动化测试适配

- `scripts/build-windows.mjs`：注入前后都把 RT_MANIFEST 设为并断言 `requireAdministrator`；
  最终 EXE 再读取一次，错误信息为 `final EXE manifest is not requireAdministrator`。
- `tests/unit/pe-manifest.test.mjs`：断言构建脚本使用 `requireAdministrator`，并保留 manifest 助手
  生成 asInvoker 测试副本的能力。
- 自动化在非交互、非提升会话中运行，**无法接受 UAC 弹窗**。因此新增
  `scripts/test-exe-copy.mjs`：读取正式 EXE、确认其确为 `requireAdministrator`，只在内存中把副本
  改为 `asInvoker`，写入 `tests/.tmp/` 后用于功能验证；**正式 EXE 本身不被修改**。
- `verify-exe` / `verify-help-exe` / `verify-p0-5-exe` / `verify-p0-2-exe` / `verify-ai-token-exe`
  都先单独断言正式 EXE 的 Manifest，再用测试副本运行原有场景。历史上直接启动 `dist` 的 UI 脚本
  （history / ai / live-status / YouTube lifecycle）同步改为测试副本。
- **真实 UAC 双击未完成自动化验收**：当前会话无法交互点击 UAC，因此列为本轮用户人工验收项，
  不声称已通过真实双击测试。

### 13.4 本轮 EXE

| 项目 | 值 |
| --- | --- |
| 文件 | `dist/LiveMemory.exe` |
| 大小 | `96,733,184` bytes（92.3 MB） |
| SHA-256 | `0cf672438a4723589f4164316e98965a6ff549a132deb30a243638a3f62531c8` |
| buildId | `e438e74803cb` |
| RT_MANIFEST | `requireAdministrator` |
| commit（构建时） | `cb286241fe5a4b3322455d661218bb0a14044983` |
| builtAt | `2026-11-14T15:28:38.727Z` |
| 资源 | `192` files；21 个必需模块 |

### 13.5 用户验收步骤

1. 完全退出旧版 LiveMemory。
2. 双击新的 `LiveMemory.exe`；Windows 应弹出标准 UAC 确认，标题/发布者按系统实际显示。
3. 点击“是”：应以管理员权限启动，控制台显示数据目录与 `Build ID: e438e74803cb`。
4. 若点击“否”：Windows 会取消启动；这是预期行为，不需要额外处理。
5. 启动后确认直播记录、历史、观众、AI 分析、备份与使用说明入口仍可正常使用。


## 14. v0.19.2 本地补丁验收（2026-11-24）

新增 `verify-memory-translation-exe.mjs`：正式 Manifest 断言 requireAdministrator，功能使用测试专用 asInvoker 副本；LOCALAPPDATA / TEMP / TMP / data-dir 全部隔离，测试 Provider 只绑定 127.0.0.1，真实 Windows Credential Manager 仅保存随机测试引用并自动删除。旧 v0.19.1 EXE 的 401 翻译失败复现 ERR_INVALID_ARG_TYPE，新构建保留正确 PROVIDER_AUTH_FAILED、支持独立重试/缓存与已保存报告下的 memory-only 恢复。不代表真实付费 Provider 或真实 UAC 点击验收；最终产物/哈希见 STATUS §0.66。


## 15. v0.19.3 翻译协议验收

构建门禁新增 `src/ai/translation/protocol.mjs`，确保 SEA 嵌入预算/解析/诊断代码。`verify-memory-translation-exe` 增加实际 length 响应下完整条目恢复与重试不重复请求该条目的验证。正式 Manifest 仍 requireAdministrator，自动化继续只使用测试专用 asInvoker 副本；真实 Provider 的 3 次 API 验证不冒充 EXE 中的真实付费验收。最终 Build/哈希见 STATUS。

最终构建 `f90ab3d39fdf`（源码 `fd88cf7`）通过 87/87 EXE 检查，其中翻译 9/9；详细产物与边界见 STATUS §0.67。

## 16. v0.19.4 翻译完整生命周期

报告翻译 EXE 验收增加跨场画像缓存只读复用、完整翻译后关闭并重启 EXE 再开报告零请求；原有截断局部保留、缺失重试、认证/旧记忆恢复继续验证。用户正在运行旧 EXE 时不强制结束；构建可用 `LIVEMEMORY_BUILD_OUTPUT=dist/LiveMemory-v0.19.4.exe` 指定独立文件，默认输出不变，Manifest 门禁不变。最终身份/测试见 STATUS §0.68；功能测试为 asInvoker 副本，不冒充人工 UAC。

最终版本化 EXE 为 `dist/LiveMemory-v0.19.4.exe`，Build `3ada1d72c57a`、源码 `818662d`，89/89 通过；默认旧路径未覆盖。完整哈希及边界见 STATUS §0.68。

## 历史配方：0.21.0-dev.1

此段保留用于历史构建追溯。现行分发与固定 Whisper、按需归档组件来源看 [发布流程](RELEASE.md) 和 [发行历史](RELEASE_HISTORY.md)。

用版本化输出 `LIVEMEMORY_BUILD_OUTPUT=dist/LiveMemory-0.21.0-dev.1.exe` 保留正式版。可将 S1 官方 x64 工具包的五个固定文件和 `ggml-base-q5_1.bin` 放在同一目录，再把该目录设为 `LIVEMEMORY_WHISPER_ASSETS`。脚本校验每件资产 SHA-256，SEA 打包和启动时执行已有资源验证。另以同目录的 `yt-dlp.exe` 提供获准在线获取，程序校验精确版本摘要。不存在时无需安装任何运行时，仍可正常导入字幕。FFmpeg 只用于验收。本开发版不覆盖正式二进制；正式 UAC 确认属于人工验收，自动流程用仓库现有 asInvoker 测试副本。
