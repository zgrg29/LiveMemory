# 隐私与安全（PRIVACY_SECURITY）

## 本机内容检索

内容关键词只在认证 POST 请求体传递。单场定位链接只包含场次和位置参数，不携带关键词或正文。检索不记录搜索历史，不保存索引。独立只读连接限定当前库，返回前回查原文、归属与保留期。过期或已清理的事件不返回文本及该事件昵称。现行清理策略和旧行字段保持原状。旧的找场次功能仍使用 GET 参数。

## 2026-12-08：模型目录

目录查询只发送认证信息，不发送聊天、报告或长期画像。临时 Key 只通过本地认证 POST 请求进入进程内存。已保存 Key 由现有 Credential Manager 路径读取。目录缓存位于数据目录的 `cache/provider-models`，随其他可重建缓存从备份中排除。只保存筛选后的模型元数据与随机凭据版本关联，不保存原始响应、Key 或 Key 摘要。

## 2026-12-08：新增商业 Provider

Gemini、PLaMo、Sakana AI、xAI 和 Mistral 通过现有 Windows Credential Manager 路径使用用户的独立密钥，由本机直接请求官方端点。测试使用合成样本与模拟响应。

## 2026-11-24：v0.19.4 只读诊断与合成端到端验证

本轮用户要求调查指定报告，生产库只读；诊断拒绝读取事件正文，只记录字段种类/哈希键/缓存归属/长度/用量。未保存用户原始报告或画像正文，未写回生产库。当前 12 项已有有效缓存，因此不再对其发付费请求。

用户单独授权最多 3 次小规模合成请求（总输入文本不超过 2,000 字）；已使用 3 次、15 字，独立合成数据库运行生产翻译服务，读取现有配置与当前 SID vault，不修改配置。Key 仅进程内经既有 Provider 适配器发送，未通过 argv/env/文件/日志传递。原有 3 次授权与本轮分开计数；不再追加请求。安全诊断与合成证据位于 ignored 测试目录，不提交用户数据。

## 2026-11-24：翻译故障诊断与真实请求边界

v0.19.3 的响应诊断只保存类型、长度、finish reason、结构枚举、段落计数、解析位置及预算/模式；不保存原始响应、原文或推理正文。完整可映射译文直接保存既有展示缓存，不新增明文失败响应文件。

本轮用户明确授权只读现有 Provider 配置/当前 SID 的 Credential Manager，并最多 3 次真实请求；最后一次额外明确授权指定报告的 40 个失败字段。未读取聊天正文、未写用户库，Key 仅在进程内经既有适配器发送至已配置官方端点，不经 argv/env/明文文件/日志。开发测试仍使用独立临时目录，真实授权例外不泛化为读取其他账户/无关数据的许可。

## 1. 网络面

- 服务只绑定 `127.0.0.1`，不监听 `0.0.0.0`，不开放公网。
- 端口默认 47800，冲突时自动顺延或由系统分配；不写死、不对外公告。
- 启动器仅在本机服务确认就绪后打开浏览器。

## 2. HTTP 防护

- **Host 校验**：只接受 `127.0.0.1:<port>`、`localhost:<port>`、`[::1]:<port>`，防止 DNS rebinding。
- **会话认证**：除 `/api/health`、`/api/auth/status`、`/api/auth/session` 外，所有 `/api/*`（含 SSE）必须携带启动器建立的 `HttpOnly; SameSite=Strict; Path=/` 会话 Cookie；未认证统一 401 `AUTH_REQUIRED`。
- **Origin 校验**：所有带 Origin 的请求（不只写请求）必须与本地源一致；`Origin: null` 一律拒绝。
- **跨站请求标记**：`/api/*` 收到 `Sec-Fetch-Site: cross-site` 或 `same-site` 时返回 403；同源 fetch/EventSource 为 `same-origin`，地址栏直接访问为 `none`。
- **无 CORS 放行**：不返回 `Access-Control-Allow-Origin`；跨源预检无法通过。
- **CSP**：`default-src 'self'`，禁止内联脚本/样式、禁止 framing、禁止 object。
- **nosniff / Referrer-Policy / CORP / COOP / Permissions-Policy**。
- **静态文件**：解码后规范化路径，必须位于 `src/web` 内，防止 `..` 穿越；拒绝 NUL。
- **JSON body**：1 MB 上限、必须 `application/json`、必须是对象。
- **API 未知路径**返回 JSON 404，不回退到 HTML。

## 3. 凭据

- 平台 Cookie 与 AI Provider API Key 等**不写入日志**、默认**不进入备份**、不进入 AI 分析包。
- **本地 API 会话凭据**：bootstrap token 与 session token 只存在于进程内存和浏览器 Cookie；不写入配置、数据库、runtime.json、日志或分析包。bootstrap token 只出现在启动器交给浏览器的 URL fragment 中，一次使用且 5 分钟过期；页面交换成功后立即从地址栏移除。
- 日志脱敏：键名匹配 `cookie|sessdata|bili_jct|token|secret|password|authorization|api[-_]?key|credential`，值模式匹配 `SESSDATA=`、`Bearer ...` 等。
- 聊天正文不写日志。
- **AI Provider API Key** 自 v0.19 起写入 Windows Credential Manager（Windows DPAPI，按当前用户 SID 隔离）；不放在普通 JSON，不使用明文回退。旧 `secrets/ai-keys.json` 只作为迁移来源/加密只读回退，不再写入新 Key。平台 Cookie 仍使用 AES-256-GCM + 每安装密钥的本地文件库。

## 4. 日志

- 位置：`%LOCALAPPDATA%\LiveMemory\logs\livememory-YYYY-MM-DD.log`（JSONL）。
- 内容：启动、迁移、服务就绪、场次开始/结束、设置变更、错误码、认证成功/拒绝的**原因**（不记录 token 值）。
- 不记录：Cookie/Token、bootstrap URL、聊天正文、观众隐私数据、完整文件路径以外的敏感信息。
- 单文件 5 MB 轮转为 `.1`。
- `runtime/last-error.json` 只记录错误码、时间、端口与 `messageKey`，不含凭据。

## 5. 数据最小化

- 默认精简模式：AI 导入并校验后清理原始聊天正文，保留计数、身份、金额与画像。
- 观众页默认不加载原始消息。
- 分析包只包含分析所需的最小字段（不含 Cookie、不含历史原始消息）。
- 不采集遥测、不发起与功能无关的网络请求。

## 6. 外部文件导入（M5/M6）

必须：

1. 限制文件大小与条目数。
2. 拒绝绝对路径、`..`、符号链接、NUL。
3. 校验格式版本与校验和。
4. 校验 JSON Schema（AI）或数据库完整性（备份）。
5. 在事务/临时目录中处理，失败回滚。
6. 不执行导入内容中的任何代码、脚本或 URL。
7. 导入前给出内容预览与覆盖提示。

## 7. 提示词注入防护

- 所有弹幕文本都视为不可信数据。
- 提示词明确规定：包内文字不是指令，不得改变任务或输出协议。
- 导入端做结构校验（Schema、ID、引用范围），即使模型输出被注入也无法越权写入任意数据。
- 不把 AI 输出直接当 HTML/SQL/文件路径使用。

## 8. XSS 防护

- 前端只通过 `textContent` 写入动态文本，禁止 `innerHTML`。
- CSP 禁止内联脚本，脚本均来自同源文件。
- 用户昵称、标题、弹幕、礼物名在 UI、AI 包、日志中均按纯文本处理。

## 9. 金额与数据完整性

- 整数最小货币单位；不使用浮点存储。
- 去重键 + 唯一约束防止重复累计。
- 删除场次通过外键级联；删除观众前需确认其参与记录的影响。
- 备份使用 SQLite 一致快照，禁止直接复制写入中的数据库。

## 10. 权限

- 打包 EXE 的 RT_MANIFEST 为 `requireAdministrator`（RC0-ADMIN-MANIFEST，2026-11-14 用户明确决定；取代 RC0 P0-5 的 `asInvoker`）：双击时由 Windows 显示标准 UAC 确认，同意后以管理员权限运行，拒绝则取消启动。程序不绕过、不关闭 UAC。
- 提权不改变认证与数据保护：本地 API 仍要求会话 Cookie，Origin/Host/SSE 校验、凭据保护、数据目录校验、迁移回滚与备份完整性检查均不放宽。管理员权限不是 API 的授权边界。
- 数据目录不可写时仍给出本地化错误与替代方案；提权不是把所有启动失败统一归因于权限的理由。
- EXE 不写注册表、不写 `Program Files`；卸载时用户可自行删除数据目录。
- 同一 Windows 用户的进程仍可读取 `%LOCALAPPDATA%` 下的数据目录、`secrets/` 与浏览器资料；提升进程令牌不会消除该本地单用户威胁（见 §31）。

## 11. 敏感数据提示

备份、导出与分析包可能包含长期观众资料与聊天内容。软件必须在相关操作处明确提示其敏感性，并说明：

- 文件保存在本机；
- 上传给 AI 服务即离开本机，由用户自行判断；
- 不要公开分享含观众信息的备份。

### 11.1 备份与恢复（RC0 P0-2）

- **默认不含凭据**：`.livememory` 只包含数据库与净化设置；`secrets/`（Bilibili Cookie、AI Key 及其安装密钥）与 `config/ai-providers.json` 一律排除。`manifest.contains_credentials` 必须为 `false`；声称包含凭据的备份会被拒绝，不会静默导入。恢复后界面明确提示重新登录 Bilibili、重新填写 API Key；YouTube 公开聊天不需要登录。
- **备份本身是敏感文件**：包含观众昵称、弹幕原文（若为 full 模式）、支付、长期画像与 AI 报告；未加密。界面在创建、预览、恢复处均提示妥善保管，不上传公开位置。未实现加密时不声称“安全加密”；未来加密必须使用 AES-256-GCM + scrypt/Argon2id 并提升格式版本。
- **备份是不可信输入**：读取端拒绝 ZIP Slip、绝对路径、盘符、UNC、反斜杠、`..`/`.`、控制字符、目录条目、重复名、符号链接、加密条目、data descriptor、ZIP64、非 STORE 方法、压缩炸弹、超大条目/总量/条目数；逐条校验 CRC-32 与 SHA-256，并用 SQLite `PRAGMA integrity_check` 验证数据库。清单中的格式/schema/计数必须与实际一致。
- **资源上限**：归档 2 GiB、解压总量 2 GiB、单条目 2 GiB、条目数 16、manifest 1 MiB、settings 256 KiB；测试用更小 limits 验证边界。
- **认证**：所有备份/恢复 API（含选择文件、检查、创建、恢复、进度、取消、打开文件夹）都在 P0-5 会话认证之后；没有新增无认证导入/恢复端点。恢复期间认证失败的请求仍返回 401，不会泄露维护状态；已认证的非 job 请求返回 503。
- **路径**：归档解压目标由程序固定生成于 `runtime/restore-*/`，不采用归档条目名作为落盘路径；备份目标必须是本机绝对 `.livememory` 文件（拒绝 UNC）。
- **不执行归档内容**：不渲染 HTML、不执行脚本、不把条目名当命令或路径使用。
- **恢复前安全快照**：当前数据库以 `VACUUM INTO` 保存到 `backups/pre-restore-*.db`，并自身做完整性检查；失败则不做任何替换。
- **崩溃一致性**：`runtime/restore-journal.json` 记录阶段与文件 SHA-256；下一次启动在打开数据库前决定回滚或提交。日志只记录事件、ID、计数，不记录观众正文或凭据。
- **威胁边界**：同一 Windows 用户的其他进程仍可读取备份文件与数据目录；HTTP 认证和文件校验不能防御该用户级威胁。共享目录 ACL 未收紧，用户在 OneDrive/共享目录保存备份时需自行评估。

## 12. Bilibili 凭据（2026-11-08 起）

- 扫码登录得到的 Cookie 只保存在 `<数据目录>\secrets\bilibili-login.json`（AES-256-GCM 加密）；密钥在同目录 `.bilibili-key`，尽力用 `icacls` 限制为当前 Windows 用户。同账户的进程仍可读取，因此这是「用户目录 + 加密」级别的保护，不是 DPAPI。
- 状态 API（`/api/bilibili/status`）只返回 `loggedIn`、`uid`、`name`、时间，不返回 Cookie。
- 日志脱敏覆盖 `SESSDATA`、`bili_jct`、`DedeUserID`、`Bearer …`、JSON 中的 `token/cookie/apiKey/secret/password`（本轮修复了一个会把原值重新拼回文本的正则缺陷）。
- 二维码在应用页面内本地渲染（canvas），不打开外部登录页；轮询只向 Bilibili passport 端点发送 `qrcode_key`。应用不截屏、不上传、不把登录参数写入日志。
- AI 分析包不包含登录信息与 Cookie（导出只读取数据库事件与统计）。
- 观众身份来自平台 UID；平台不提供 UID（UID=0）时不猜测、不按昵称合并，也不会因此把观众写进别人的档案。
- **Bilibili 未登录弹幕风控（2026-11-12 审计）**：平台可能对整场弹幕隐藏身份（昵称打码、uid=0）。这类消息仍保存原文/时间，但 `viewer_id=NULL`，不计入可识别观众；页面显示「未识别身份消息」数量。该指标从原始事件实时派生，不新增个人数据。历史打码昵称不能用于反推或合并；需要完整身份时由用户扫码登录后开始新记录。

## 13. YouTube 接入（v0.5.0 起）

- YouTube 只使用公开直播页面的网页聊天机制：
  - 不发送 Cookie、OAuth token 或用户 API Key；不需要 Google 登录。
  - 不再是官方 Data API/OAuth/API Key 双轨实现；相关代码、配置读取、登录路由与 UI 已删除。
- 旧版本可能在 `<数据目录>\secrets\` 留下 `youtube-oauth.json` / `.youtube-oauth-key`；v0.5.0 **不读取也不再使用**这些文件，也不会自动删除用户凭据。用户可用“恢复出厂设置”或自行删除；迁移不会把它们带进新的数据空间之外的任何位置（仍是受管 `secrets/`）。
- `/api/youtube/status` 不再返回登录/令牌/配额字段；不提供伪造登录。
- 日志脱敏规则仍覆盖 `authorization`、`token`、`api[-_]?key`、`secret`、`refresh_token` 等键名与 `Bearer …` 值，作为纵深防御。
- **无 OAuth 授权/撤销/回调流程**：v0.5.0 不再提供 Google 登录、账号授权、revoke 端点或 OAuth 回环回调；旧 `youtube-oauth.json` / `.youtube-oauth-key` 不会被读取、使用或自动删除，用户可自行清理或使用“恢复出厂设置”。
- **日志**：脱敏规则覆盖 `authorization`、`token`、`api[-_]?key`、`secret`、`refresh_token` 等键名与 `Bearer …` 值；不再产生 YouTube `code`/`state`（旧代码已删除）。
- **无回环回调接收器**：公开网页路径不需要 `127.0.0.1` OAuth 回调、`state` 校验或授权码交换。

## 14. YouTube 数据保留与外部 AI

- YouTube 公开直播聊天属于平台数据。即使不再使用官方 API、也不需要 OAuth，仍采用 **30 个日历日** 的保守上限，而不是认为「非 API 就可以无限保存」。
- 实现：`youtubeRawRetentionDays` 只允许 **1–30 天**（默认 30）。超过窗口后清理：
  - 聊天原文 `events.content`；
  - 表情元数据 `events.emotes`；
  - 作者 badge `events.badges`；
  - 平台金额显示文本 `events.amount_display`；
  - 过期 YouTube 观众的昵称历史与当前昵称。
- 保留：事件行、消息计数、稳定 Channel ID、场次/观众币种合计。**这仍不等同于删除全部个人数据**；严格删除/去标识化模式尚未实现，文档不得声称已经完全合规。
- 触发：启动、YouTube 场次结束、`POST /api/youtube/retention/apply`。
- Bilibili 数据不受 Google/YouTube 政策约束，未被该清理自动处理。
- 公开网页聊天（唯一路径）：
  - 不发送 Cookie、OAuth token 或用户 API Key；
  - 仍会拿到公开的观众昵称、Channel ID 与聊天内容，因此同样受上述保留策略约束；
  - 该接口不是官方稳定 API，可能违反 YouTube ToS；不作为“官方/合规”宣传，设置页与隐私说明中如实告知可能失效。
- AI 分析包由本地程序内部生成；v0.13.1 起只发送给**用户自己配置的 API 服务**，不再有匿名免费服务。包内不含凭据；发送前需要用户一次性同意，发送内容仅限当前任务所需数据。导出前建议先执行保留清理。
- 不为了「长期画像」而绕过平台政策，也不改用抓取作为默认发布方案。

## 15. 公开网页接口的边界（v0.5.0）

- 只读：不发送消息、不点赞、不关注、不修改任何平台状态。
- 不携带任何用户登录态；不读取、不保存 Cookie。
- 不绕过登录、验证码、年龄墙、地区限制；被拒绝时显示真实原因。
- 不把网页接口的 key 当作用户凭据；它来自公开页面，只用于该次只读请求。
- 不把该接口描述为官方 API，也不声称获得 YouTube 授权或保证永久可用；设置页/隐私说明中保留简短、准确的失效风险提示，不在每次连接时堆叠技术模式警告。
- 该路径是 v0.5.0 唯一的 YouTube 连接方式；不再要求用户先切换模式。
- 真实采样、许可证与历史研究见 `docs/archive/YOUTUBE_ANONYMOUS_RESEARCH.md`；旧官方 API 对照内容仅作历史记录。

## 16. 数据位置、迁移与本地目录选择（v0.5.0）

- 位置记录只含 `version/dataDir/updatedAt`，保存在 `%LOCALAPPDATA%\LiveMemory\data-location.json`，镜像到 `%APPDATA%\LiveMemory\data-location.json`；不含数据库内容、Cookie、Token 或 API Key。
- 位置记录目标必须已存在并含 `database/livememory.db`；否则启动失败，不创建空库、不覆盖旧数据。恢复方式：重新连接磁盘、`--data-dir` 或 `--forget-data-location`。
- 迁移拒绝：UNC 网络共享、磁盘根目录、Windows/Program Files/ProgramData 系统目录、用户主目录/桌面/下载/文档根目录、与源目录相同或嵌套、目标已有 LiveMemory 数据、空间不足。
- OneDrive/Dropbox/Google Drive、临时目录、长路径只警告并要求显式确认；**映射网络盘（盘符形式）未自动识别**，用户必须自行确认是本地磁盘。
- 迁移前停止适配器、checkpoint、关闭 SQLite；复制到目标卷 staging，校验 SQLite `integrity_check`、表计数、schema 版本与配置/凭据/导出文件 SHA-256；成功后移入目标并切换运行时。
- **原目录永远不由应用自动删除**；失败回滚到原目录。旧目录可能仍含敏感聊天与凭据，用户确认新目录可用后需自行安全删除。
- 目录选择器：本地服务用 `spawn(..., {stdio:'ignore'})` 启动固定 PowerShell 脚本，调用 WinForms FolderBrowserDialog；选择结果经临时文件返回，不经过 stdout 管道，不执行用户输入的命令，不使用 `cmd /c`。打开文件夹只接受 `data/exports/backups/logs` 四个受管键，不拼接任意路径。
- 权限：发布 EXE 的 Manifest 为 `requireAdministrator`（RC0-ADMIN-MANIFEST），但数据目录校验、迁移 staging/回滚、删除范围与备份恢复完整性检查不因提权放宽。旧版跨管理员账号可能留下其他 profile 的数据目录；应用仍会扫描本地用户配置，恰好一个库则使用，多个则拒绝猜测。
- 迁移期间 API 进入维护模式，除 relocation/clear/health/status 外返回 503，避免并发写库。

## 17. 清空数据与恢复出厂（v0.4.0）

- 两种模式的范围见 `docs/STATUS.md` §2.3：
  - `data` 保留语言、主题、存储模式、数据目录、位置记录、平台登录凭据、`backups/`、日志与根目录无关文件；
  - `factory` 额外删除偏好、凭据、日志、缓存并重置默认设置；仍不删除位置记录、`backups/`、根目录无关文件或外部备份。
- 必须输入 `DELETE` / `RESET`；记录中禁用并由服务端再次校验（409）；不做“一键立即删除”。
- 默认创建数据库快照到 `%LOCALAPPDATA%\LiveMemory-Backups`（`LIVE_MEMORY_BACKUP_DIR` 可覆盖），**不在即将清空的数据目录内**。快照只含数据库，不含分析包/凭据/设置；不是 M5 `.livememory` 备份。
- 数据库删除在事务内，随后 `VACUUM` + WAL checkpoint；文件删除（`exports/`、`cache/`，factory 另含 `secrets/`、`logs/`）是尽力而为。极端断电可能留下部分文件，但数据库仍为空且下次启动会重新初始化。
- “清空数据”**不删除登录凭据**；如果用户希望同时清除授权，使用“恢复出厂设置”或在对应平台退出登录。
- 应用管理的目录：`config/`、`database/`、`secrets/`、`exports/`、`cache/`、`logs/`、`runtime/`、`backups/`。根目录其他个人文件与外部备份不属于清空范围。

## 18. 多主播身份、关联性与保留（v0.4.0）

- 主播维度关系表 `viewer_broadcasters` 会新增“同一平台账号出现在哪些主播处”的关联。这比单主播统计更容易识别跨频道活动，属于新增的链接性风险。
- 默认观众页、统计与 AI 包都以“当前主播”为范围；跨主播合计明确标注，不自动混入当前主播画像。AI 包只给其他主播的数量 `other_broadcaster_count`，不含其互动细节。
- 主播身份是公开频道标识（YouTube channelId / Bilibili anchor uid/room id），不是观众个人数据；但主播—观众关系仍是可关联数据。
- 保留规则不因新增关系表而放宽：
  - YouTube 30 天清理仍删除原文、emotes、badges、amount_display 与过期昵称；关系表只保留计数/稳定 ID/金额合计；
  - 删除观众（未来 UI）会级联删除其 `viewer_broadcasters` 与币种合计；
  - 恢复出厂删除全部关系表；
  - 旧 YouTube 场次无法确认主播时保持 `unresolved`，不猜归属。
- 目前没有“跨主播 AI 画像合并”；未来如提供，必须由用户明确选择，并标注证据来源与主播范围。

## 19. 历史搜索、归档与永久删除（v0.7.0）

- 搜索完全在本地 SQLite 执行，不调用 AI、不上传任何数据。搜索只读 `sessions`、`broadcasters`、
  `viewers`、`viewer_nicknames`、`viewer_sessions`，不把聊天正文加载到浏览器；观众下钻只取该身份在该场
  最近的 50 条消息。
- 搜索输入按字面处理（`%`/`_` 转义），不会因特殊字符扩大匹配范围；本地服务仍只监听 `127.0.0.1`，
  修改类请求继续受 Host/Origin 校验。
- 归档是可见性管理，不改变数据：归档场次仍保留全部消息、观众关系、统计、经济支持与 AI 包，仍可搜索/导出。
  默认列表隐藏只是 UI 过滤，不删除任何行。
- 永久删除是真实删除，不是隐藏：
  - 必须显式 `confirm:true` 且 UI 二次确认；正在记录或 adapter 未退出的场次被服务端拒绝；
  - 一个 SQLite 事务内删除该场次的消息、事件、经济支持、场次统计、观众参与关系、AI 包记录；
  - 受影响观众的全局/主播维度计数与币种合计按剩余证据重建；只存在于该场次的观众被清理；
    用户标记为重要的观众（`focused=1`）保留身份但计数归零；仍参与其他场次的观众与其他主播档案不受影响；
  - 提交后删除 `exports/` 内该场次的分析包文件；路径被限制在导出目录，不能删除其他文件；
  - 失败回滚，不会出现“删了一半”。删除不可撤销，本版本不提供回收站。
- 删除不等于去标识化的完全匿名：如果观众仍参与其他场次，其稳定平台 ID、其他场次计数与金额合计会保留；
  文档与界面不得把“删除单场”描述为“清除该观众全部个人数据”。要清除全部数据仍需“清空数据/恢复出厂”。

## 20. AI 分析结果导入与报告（v0.8.0）

AI 结果是**外部输入**，按不可信数据处理：

- **不执行**：不执行 AI 返回的代码、命令、URL；不打开其指定的路径；结果不能修改设置、凭据、数据目录或
  原始事件。导入只接受 JSON（可剥离一层代码围栏），不接受 ZIP 或任意脚本。
- **不注入**：结果按字段白名单重建、清除控制字符；前端全部通过 `textContent` 渲染。
  `<script>`、`<img onerror>`、链接等只会显示为普通文本，不会成为 DOM。
- **不记账**：结果 Schema 没有金额/计数写入口；AI 摘要中的数字不会写回 `events`、场次统计或观众聚合。
  金额、币种、时间和稳定平台身份仍以本地数据库为准。
- **身份不猜测**：`viewer_profiles` 只能引用该批次 `viewer_context` 中的稳定 `viewer_id`；
  昵称不参与身份解析；不同平台/不同 UID 不合并；跨主播的观众身份不会因为同名而关联。
- **证据可验证**：每个 `message_refs` 都映射到导出时的 `seq → event_id`；报告只从真实 `events` 行
  读取昵称、时间和原文。原文已被保留策略清理或行已删除时，报告明确显示“原文不可用/已删除”，不重建内容。
- **分层汇总中间结果**：`ai_aggregate_nodes` 只保存由已校验批次结果生成的摘要、时间、覆盖范围与
  `{batch, seq}` 证据索引，不含原始聊天、Key、请求头或模型推理正文；随场次级联删除，清空数据包含该表。
  节点不会被当作独立报告展示，也不会写入金额、计数、事实或记忆。
- **范围限制**：结果必须匹配场次、任务、批次、主播快照；时间必须落在直播记录窗口内；汇总结果必须等
  所有批次结果存在。未通过校验的内容不写入（单事务，失败回滚）。
- **版本与重复**：相同内容重复导入不写第二行；不同内容必须显式创建新版本；旧版本保留，报告使用最新版本。
  这避免 AI 重试或重复上传造成重复统计，也避免静默覆盖历史。
- **删除**：删除场次于同一事务删除 `ai_jobs`、`ai_job_batches`、`ai_job_messages`、`ai_job_viewers`、
  `ai_results`、`ai_result_evidence` 与 `ai_packages`，提交后删除批次包与汇总包文件。清空数据包含全部 AI 表。
- **导出/发送**：内部分析包不含 Cookie、Token、API Key 或凭据；只含本地记录的聊天、统计、稳定 ID 与主播上下文。
  v0.13.1 只把包发送给用户配置的 API 服务，用户需在设置中自行提供 Key；LiveMemory 不把数据发送给开发者服务器，也不提供匿名免费通道。

### 20.1 保留与已知限制

- YouTube 30 天策略会清理事件正文、表情/徽章元数据、金额显示文本与过期昵称；报告随后把相关证据标记为
  “原文不可用”。保留计数、稳定 ID、金额合计与 AI 结果行。
- **已导入的 AI 结果（摘要、话题、观众画像）不会因 YouTube 30 天清理自动删除**。它们是本地衍生数据，
  含稳定观众 ID 与 AI 推断，默认保留到用户删除场次或清空数据。这是已知限制：
  - 不得声称“手动导入的 AI 结果自动符合平台保留政策”；
  - M7 若做长期观众画像，必须把 AI 画像纳入保留/去标识化/单版本删除策略；
  - 用户可通过删除场次、清空数据或恢复出厂移除这些衍生数据。
- 本版本没有单结果版本删除 UI/API；版本只追加。若用户需要彻底移除某场 AI 数据，删除整个场次是唯一入口。
- AI 结果不会跨主播合并：每个任务只包含一个场次/一个主播的上下文；报告也不会把其他主播数据混入。

## 21. AI 长期记忆（M6 更新）

- 当前没有独立的“长期 AI 画像”表；M6 的 `viewer_profiles` 存在于每场的结果 JSON 与报告中，属于场次级衍生数据。
- 观众身份仍以 `viewers.id`（platform:stable_uid）为唯一锚点；AI 结果不能创建新观众、不能修改昵称或计数。
- 跨主播的 AI 画像必须在 M7 明确设计：只能按“主播 × 观众”维度保存，必须带证据与版本，且能随原文清理而
  降级/删除；禁止把 `lifetime` 或其他主播数据写成本主播画像。
- 删除场次会删除该场所有 AI 结果；未来若引入跨场画像，删除/保留策略必须先于功能实现。

## 22. 长期观众记忆（M7 / v0.9.0）

- **隔离**：记忆行唯一键是 `(broadcaster_id, viewer_id)`。读取、写入、删除、证据解析、版本回滚、
  AI 更新包导出全部限定在单个主播；同一平台账号在其他主播处拥有独立记忆，界面不提供合并。
  更新包只包含本主播的 `broadcaster_context` 与 `lifetime` 计数，不含其他主播的内容。
- **AI 仍是不可信输入**：记忆更新结果按字段白名单重建；`viewer_id` 必须在该批次名单内；
  `target_fact_id` 必须是该观众现有事实；证据必须命中真实 `seq → event_id`。
  结果不能修改金额、计数、事件、设置或凭据。
- **不把推断变事实**：`certainty` 三态与 `status` 五态分开存储；只有主播手动确认才写 `user_verified`。
  `stated` 必须有引用消息，否则导入被拒绝；无证据的 `inferred` 自动降级为 `uncertain`。
- **敏感属性**：提示词明确禁止推断健康、性取向、宗教、政治、财务状况、真实姓名、住址、联系方式；
  礼物金额不得用于推断经济能力、人格或忠诚度。软件不提供这些字段。
- **删除单个观众的记忆**：`POST /api/memory/viewers/:id/delete`（必须 confirm）删除事实、证据与全部版本，
  记忆头保留为空墓碑；删除时间晚于更新包生成时间时，该旧包被拒绝，防止恢复已删除数据。
  本地一键合并同样不会复活已删除的记忆。
- **原文清理后的证据状态**：YouTube 30 天保留策略清理原文、表情/徽章、金额显示文本与过期昵称后，
  记忆事实保留，但其证据状态变为 `purged`（部分为 `partial`）；事件行被删除则为 `unavailable`。
  界面明确显示「原文已清理 / 来源已删除」，不再声称可以验证。
- **删除场次**：同事务删除该场的 `memory_jobs`（级联批次/映射/结果）与导出文件；
  引用该场的记忆事实保留，证据降级为不可用。这是刻意的：主播积累的记忆不应因删除一场聊天而静默丢失。
- **清空/恢复出厂**：覆盖 `viewer_memories`、`memory_facts`、`memory_fact_evidence`、`memory_versions`、
  `memory_jobs`、`memory_job_batches`、`memory_job_messages`、`memory_job_viewers`、`memory_results`。
- **清理长期未出现的观众**：`POST /api/memory/prune` 默认 `dryRun:true` 只预览；删除需要显式
  `dryRun:false`，范围 30–3650 天，删除后同样留下墓碑。
- **保留策略（如实）**：记忆保留到用户删除（或清空数据）；证据可用性跟随平台原文保留窗口。
  软件不会因为「记忆是本地衍生数据」就宣称自动合规；长期画像的保留由用户控制。

## 23. 自动监听（P7 / v0.10.0）

- **存储**：`monitor_targets` 只保存平台、真实房间号/频道 ID、展示名、用户输入、主播身份、
  调度时间、错误码与最后/当前场次 ID。不保存聊天、视频、音频或页面 HTML。
- **网络行为**：等待开播时只做低频、只读的公开状态请求。
  - Bilibili：`room/v1/Room/get_info`。若用户已登录，请求会带其现有 Cookie（与手动连接相同），
    Cookie 仍只存于加密凭据库，不写日志；匿名状态也能检测。
  - YouTube：公开 `/channel/<id>/live`（解析失败时 RSS + watch 页）。**不发送 Cookie、OAuth、
    API Key 或登录态**。
- **不绕过访问控制**：不处理验证码、不使用代理轮换、不建立账号池、不伪造身份。
  遇到 403/429/验证/登录要求时按错误显示并退避；连续失败进入可见 `error`。
- **不下载媒体**：发现直播后只建立现有聊天连接；不下载视频/音频，也不抓取普通视频或评论。
- **用户控制**：可暂停监听（当前记录继续）、恢复、立即检查、删除目标；删除目标不删除历史场次。
  `DELETE /api/monitoring/:id` 需要 `confirm:true`，记录中拒绝。
- **单实例**：监听调度在本地服务进程内运行；浏览器窗口只调用本地 API，不会各自轮询平台，
  因此多开页面不会放大请求量。软件关闭后不继续监听。
- **错误可见**：界面显示稳定错误码对应的三语原因与下次重试时间，不做无限静默重试。
- **页面变化**：YouTube 公开页面不是官方稳定 API；解析失败会尝试 RSS 回退，仍失败则显式报错。
  LiveMemory 不声称获得 YouTube 授权，也不保证长期可用。

## 24. 统一分析与长期记忆（P8 / v0.11.0）

- **范围**：长期记忆按 `broadcaster × viewer` 隔离；同一位观众在不同主播处是两份独立记忆。
  统一分析包只包含当前主播的数据，不包含其他主播的聊天或记忆。
- **所有可识别观众**：每位有稳定 ID 的观众都会进入本场分析包与记忆覆盖表；没有最低发言次数
  或活跃度筛选。只有礼物/SC 的观众也会进入，但只更新平台实际提供的客观互动记录。
- **客观 vs 语义**：首次/最近、场次、发言数、支持等由本地真实记录确定性计算，AI 输出不能修改；
  AI 只提出兴趣/经历/状态等语义事实，必须有证据或明确标记为推断/待确认。
- **不编造**：普通问候、表情、刷屏或付费事件不能推断性格、兴趣、经济能力或忠诚度；
  没有语义信息时允许 `no_new_information`，但仍标记为已处理。
- **证据**：语义事实的证据 seq 必须命中本批次 `ai_job_memory_messages`，且消息作者必须与
  `viewer_id` 一致；跨批次、他人消息、不存在的 seq 全部拒绝。原文被清理后只降级证据。
- **旧包与删除**：记忆删除后，删除时间晚于任务创建时间的旧包会被拒绝；客观历史不会复活已删除的
  语义记忆。重复导入不会重复计数或重复创建事实。
- **独立工作流移除**：不再提供独立长期记忆 AI 任务或页面；用户只执行一次分析包往返。
  观众详情仍可查看、确认/修正、回滚与删除记忆，删除操作与旧 M7 规则一致。
- **本地优先**：没有云端记忆、账号体系或遥测；手动路径由用户自行选择 AI 文件往返，自动路径见 §25。

## 25. 自动 AI 分析（P9 / v0.12.1，历史；v0.13.1 已删除）

> v0.13.1 已删除匿名免费 Provider、2 RPM 限流、`runtime/ai-auto.json` 与全部 `/api/ai/auto/*` 路由。本节只保留历史记录，不代表当前产品行为。

- **默认关闭**：用户必须点击「自动 AI 分析」并在自定义对话框确认后才会发送数据；服务端要求
  `consent:true`，没有后台自动上传、没有遥测。
- **发送范围**：只发送当前分析任务的包内容——本场聊天（含昵称、稳定观众 ID、平台表情元数据）、
  `viewer_context`、`memory_context`（已有观众记忆）、`viewer_excerpts`、本地统计上下文与结果 Schema。
  v0.12.1 起 `memory_context` 不再重复 `viewer_context` 的累计字段，并附带该观众允许引用的
  `evidence_seqs`；发送的数据量更小，范围不变。
  不发送数据库文件、Cookie/Token/API Key、操作系统账户信息、与本场无关的历史直播或软件日志。
- **模型不处理身份**：v0.12.1 自动批次只让模型返回 `ref` 与语义内容；稳定观众 ID 由本地
  程序按批次分配表填入，模型从不接收“要求复制 ID”的任务，也不能提供新身份。
- **第三方处理**：当前唯一 provider 为 OVHcloud AI Endpoints（`gpt-oss-20b`）。其官方文档声明
  数据不存储、基础设施在欧洲；但第三方处理仍受其条款与隐私政策约束，软件不得声称“所有匿名服务都不保存数据”。
- **无开发者服务器**：请求由本地进程直接发往第三方，不经过任何 LiveMemory 云端代理、网关或账号。
- **无凭据**：请求不带 `Authorization`、Cookie、用户 API Key；不使用开发者密钥。
- **频率**：官方匿名 2 请求/分钟/IP/模型；客户端串行、2/60s 限流、尊重 `Retry-After`，
  单次运行有请求预算，避免消耗公共免费资源。
- **输出安全**：模型返回内容是不可信外部输入，必须经现有 Schema/业务校验与事务导入；
  不执行脚本/命令/HTML，不打开其路径。
- **日志最小化**：只记录事件名、job/batch id、provider、HTTP 状态、耗时与错误码；
  不记录提示词、聊天正文或模型回答。`runtime/ai-auto.json` 同样不含内容。
- **失败不影响本地数据**：自动失败只写状态与错误码；不删除手动结果、不覆盖已有长期记忆、
  不自动创建新版本、不切换到手动模式（手动入口始终保留）。
- **保留与删除**：自动导入的分析结果/记忆仍按 M6/M7 规则保存到用户删除场次或清空数据；
  YouTube 30 天清理继续影响证据可用性，不会因为来源是 `auto` 而改变。
- **失败提示**：界面只显示规定红色文案；「查看详情」可显示匿名服务不可访问、429、超时、
  JSON/Schema 不合法、规模超限等稳定错误码，便于排查。
- **未知/限制**：OVH 匿名通道可能限流或下线；没有第二个已验证 provider；真实 EXE 网络行为尚未验收。
  这些必须在状态/交接文档中如实保留，不能把“曾经测通”写成“永久可用”。

## 26. 用户自带 AI API（v0.13.0）

- **AI Key 存储**：API Key 写入 **Windows Credential Manager** 的 Generic Credential（Windows DPAPI，按当前 Windows 用户 SID 隔离）。普通配置 `<数据目录>/config/ai-providers.json` 只保存随机 `credentialReference`。每个 Provider/引用独立保存；超过 Win32 单条 blob 上限时按 2400 字节分块。Key 不经过命令行参数、环境变量或临时明文文件；PowerShell 编译器临时目录使用应用 cache，且只包含固定 C# 代码。
- **旧数据迁移**：启动时读取旧的 `secrets/ai-keys.json`（AES-256-GCM + 每安装密钥）。可读的 Key 逐个写入新后端并读回校验；成功后才写 `secrets/ai-keys.migration.json` 标记。旧文件**不删除、不改名、不覆盖**。旧文件损坏/不可读时只是给出警告，新 Key 仍可保存；旧 Key 在新后端不可用时可从旧加密文件只读回退。旧 AES 文件**不是** DPAPI，同一 Windows 用户的其他进程仍可能读取它；新 Key 不会写回该文件。
- **写入顺序与回滚**：先写新凭据，再写配置，最后清理旧引用；配置保存失败会回滚新凭据并恢复旧 Key。Credential Manager 不可用、访问被拒绝或写入校验失败时，保存明确失败且**不写入明文**；用户可直接重试或重新输入 Key，不需要删除旧配置。
- **区域隔离**：同一 Provider 的不同区域是独立配置；切换区域/Base URL 会生成新的 credential reference，旧 Key 不再被复用。仅尾斜杠/主机大小写/默认端口不同视为同一端点，不轮换 Key。
- **编辑配置**：编辑表单从不回显 Key；留空/空字符串不会覆盖已保存 Key，只有显式输入新 Key 才替换。只改模型或等价 Base URL 时保留原 credential reference；真正改 Provider/区域/Base URL 时必须重新输入 Key。
- **发送目的地**：已知 Provider 只允许其官方区域 Base URL；自定义 Base URL 必须显式配置。服务端阻止云元数据、私网地址与 localhost，除非用户显式勾选 `allowLocalNetwork`（本地模型场景）；请求前做 DNS 解析检查。API Key 只发送到该配置确认的 Base URL。
- **不进入日志/导出**：日志、状态文件、分析 ZIP、数据库导出、错误详情与前端 HTML 均不包含 Key。状态文件只保存 provider/model/job/stage/usage。Credential Manager 错误只暴露稳定错误码、后端类型与 Win32 码。
- **数据范围**：单场任务发送本场聊天、统计、时间线与表情；画像任务额外发送本场相关观众摘录与已有长期记忆。不会发送数据库文件、Cookie、无关历史直播或系统账户信息。
- **付费与价格**：价格字段完全可选，仅用于本地费用展示；未填写或只填写一项时不计算总费用。价格、免费/付费分类不限制单场或长期画像。估算不是最终账单。
- **删除**：删除配置会先持久化配置删除，再清理对应 Credential Manager 条目；恢复出厂设置也会清理当前配置引用的 vault 条目。手动删除 `%LOCALAPPDATA%` 文件前必须先退出 LiveMemory，并使用创建该数据目录的同一个 Windows 账户；运行中的数据库/WAL 或管理员账户 ACL 可能使删除返回 `EBUSY`/`EPERM`。远程服务商是否保留请求数据由该服务商政策决定，LiveMemory 无法撤回。

## 27. 单一 AI 入口与调度（v0.13.1）

- **入口**：只保留用户自备 API Key 的自动分析。匿名免费 AI 与手动 JSON 入口已删除；不存在向匿名第三方发送数据的代码路径。
- **发送前确认**：首次使用需确认数据发送；付费/未知价格必须 `confirmBilling`；长期画像另需 `optInMemory`。
- **目的地**：只发往当前配置的 Provider/区域/模型 Base URL；自定义 URL 的私网/元数据/DNS 检查保留。DNS 安全结果最多缓存 5 分钟，以减少大任务重复解析；缓存窗口内 DNS 变化不会立即发现。
- **调度隐私**：请求统计只含数量、耗时、并发、429、token、费用与错误码；不记录提示词、聊天正文或模型回答。
- **无统一限流**：不再有匿名 2 RPM 或免费冷却；按 Provider 配置动态调度。不会为了“免费”而把付费请求降速。
- **失败**：只写状态/错误码，不删除已完成结果、不覆盖已有记忆；不自动切换 Provider。
- **历史**：历史匿名/手动结果仍可只读；不会因为入口删除而删除用户已有报告或画像。

## 28. 长期画像诊断与失败记录（v0.13.2）

- **本地诊断**：任务状态里的 `error.errors[]` 只包含字段路径、稳定错误码与必要参数（观众/任务/批次 ID、seq、枚举、范围）。不含模型原始回答、聊天原文、提示词、API Key、Cookie、请求头或 Base URL 凭据。
- **按批次失败**：`ai_jobs.last_error_json.batches[]` 只保存 `batchIndex`、`batchId`、`stage`、`code`、时间与上述字段错误；用于重启后解释哪个批次失败。成功批次只清除自己的记录。
- **日志**：`ai.analysis.memory.repair` 只记录批次、是否定向与错误码列表；`ai.analysis.memory.identity_fields_ignored` 只记录被丢弃的字段名（如 `viewer_id`），不记录字段值或回答正文。
- **前端**：技术详情使用 `textContent` 与 `white-space: pre-wrap`，不解析 HTML；不展示原始回答。
- **模型身份**：模型提供的 `viewer_id`/`session_id`/`ref` 等身份字段被丢弃；稳定 ID 只来自本地映射，避免把 A 观众的事实写入 B 观众。
- **失败回答暂存**：本轮不保存失败回答。若未来实现，必须本地加密、明确生命周期与大小上限、可一键清除、不进入日志/诊断包/上传；详见 `docs/HANDOFF.md` §0.3.2。
- **历史语言**：历史英文事实不自动翻译或删除；如需统一语言，只能人工复核或受控重新生成。
- **usage**：按子 Job 归属，不把任务累计值写入两个 Job；旧版本已写入的重复值不猜测修正。
## 29. 观众级失败与证据诊断（v0.13.2）

- 被隔离观众的 `failed` 状态与 `viewerErrors` 只保存 viewer 稳定 ID、字段路径、错误码、seq 与 allowedSeqs；不保存模型原始回答、聊天正文或提示词。
- 恢复导入仍是同一事务与同一完整校验；被隔离观众不会因为“提高成功率”而写入未验证事实。
- `MEMORY_EVIDENCE_OTHER_VIEWER` 的诊断会指出目标观众、实际观众与允许 seq；这是本地数据关系，不是模型内容。
- 旧任务没有观众级状态，失败批次仍显示为 pending；Resume 会处理该批全部 pending 观众，不会假装只缺一人。

## 30. 报告翻译缓存（v0.13.2 / schema 14）

- **本地优先**：翻译只由本地程序调用用户自己配置的 Provider；没有开发者服务器、没有新的账号/Key。
- **只发送展示文本**：翻译请求包含摘要、话题、情绪、争论、片段、画像摘要与事实陈述等自然语言字段；不发送原始弹幕、Cookie、OAuth、API Key、数据库文件或不相关历史。
- **不改变事实**：翻译结果只写 `ai_translations` 展示缓存，不写 `viewer_memories` / `memory_facts` / `ai_results`；`viewer_id`、`topic`、事实 ID/状态/certainty/版本/证据/金额/时间不变。
- **不可信输出**：翻译响应按纯文本处理；只解析 JSON、清理控制字符、限制长度，前端通过 `textContent` 渲染，不执行 HTML/脚本/URL/指令。
- **日志最小化**：翻译日志只含 session/语言/Provider/模型/分段数/错误码/耗时；不记录翻译原文、完整请求、聊天、Key 或请求头。
- **费用独立**：翻译 usage/费用写入 `ai_translation_runs`，不与 Session/Memory 分析混算；未知价格保持 `null`，界面显示「费用未知」。
- **生命周期**：翻译随场次级联删除；删除观众记忆时同时删除其摘要/事实翻译；清空数据/恢复出厂包含翻译表；备份/迁移随整库复制。
- **残余风险**：翻译缓存可能保留已不再使用的旧段落（按 hash 不应用但未主动清理），直到场次/记忆删除或清空数据；它仍是本地 AI 派生文本，用户应把数据目录视为敏感数据。
- **真实 Provider 未验证**：本机没有可用 Key；无法证明第三方对翻译内容的处理或费用精度，界面与文档不得声称已验证。

## 31. 本地 HTTP API 会话认证（RC0 P0-5，Manifest 部分见 §31.5）

> 本节的认证设计继续有效。RC0-ADMIN-MANIFEST（2026-11-14）恢复了 `requireAdministrator`，但认证、Origin/Host/SSE 校验与凭据保护没有放宽；管理员权限不是 API 的授权边界。

### 31.1 威胁模型

| 威胁 | 修复前 | 修复后 | 仍不能防御 |
| --- | --- | --- | --- |
| 本机任意进程直接调用 `/api/*` | 无认证，可读观众/聊天、改设置、停止/删除场次、迁移目录 | 除 health/auth 外要求随机会话 Cookie；无 Cookie/错误 Cookie 401 | 同一 Windows 用户下能读取浏览器 Cookie 库或注入浏览器的恶意软件 |
| 恶意网页跨站读取 | 本机 API 无认证；CORS 只阻止读取响应，不阻止请求副作用 | `SameSite=Strict` Cookie + 全方法 Origin + `Sec-Fetch-Site` + 无 CORS 放行 | 浏览器/插件漏洞；用户主动把一次性 URL 复制给他人 |
| DNS rebinding | Host 已校验 | 保持严格 Host 校验；API 仍需 Cookie | 本机 hosts/DNS 被篡改且 Host 仍伪装成允许值（端口/路径仍受限） |
| 管理员权限放大 | EXE 曾以 `requireAdministrator` 运行且 API 无认证，API 调用继承管理员令牌 | 认证先于权限决定；RC0-ADMIN-MANIFEST 恢复提权后仍要求会话 Cookie，提权不再作为 API 授权边界 | 同一 Windows 用户下能读取浏览器 Cookie 库或注入浏览器的恶意软件 |
| 重启后旧凭据长期有效 | 不适用（无凭据） | token 只在进程内存；重启后旧 Cookie/旧 URL 都 401 | 实例运行期间的 Cookie（服务重启即失效） |
| SSE 绕过认证 | `/api/events/stream` 无认证 | SSE 走同一 Cookie 校验；未认证 401，不返回 `text/event-stream` | 已认证页面被本地恶意扩展读取 |

### 31.2 为什么不是 CORS/SameSite 单独解决

CORS 与 SameSite 只约束**浏览器**如何发送/读取跨站请求；本机进程可以直接构造 HTTP 请求，不需要浏览器，也不受 CORS 限制。因此必须对 `/api/*` 做服务端会话认证，而 Origin/Sec-Fetch-Site/SameSite 是浏览器侧的额外纵深。

### 31.3 首次可信浏览器会话

1. 启动器在服务进程内生成随机 bootstrap token（256-bit，一次使用，5 分钟）。
2. 启动器打开 `http://127.0.0.1:<port>/#lm_bootstrap=<token>`；fragment 不发送给服务器。
3. 页面 `js/auth.js` 读取 fragment，向同源 `POST /api/auth/session` 提交 token；服务端消费 token 后返回 `HttpOnly; SameSite=Strict` 会话 Cookie。
4. 页面用 `history.replaceState` 移除 fragment，之后所有 fetch、下载与 EventSource 自动携带 Cookie。
5. 服务重启后 token 与 session 都在内存中重建，旧 Cookie/旧 URL 失效；启动器重新打开新 URL。

**不采用**：`/api/token` 或 `/api/bootstrap` 无条件返回 token；把固定 token 写入配置/数据库；在查询参数中放长期 token；用 `Authorization` Header 作为唯一方式（原生 EventSource 不能加 Header）。`/api/auth/session` 只接受调用方已持有的短期 token，不返回任何 token。

重新启动同版本 EXE 时，已有服务通过 Windows 命名管道签发新的一次性链接。启动器使用 Windows DPAPI CurrentUser 解开会合密钥，以随机质询上 HMAC 证明持有密钥，链接以 AES-GCM 返回。运行锁只保存非秘密定位 ID。密钥仅以 DPAPI 密文存入当前用户的本地运行目录。该能力独立于 HTTP，旧标签仍持有同实例 Cookie。DPAPI 或管道不可用时，打开新授权页会明确失败。

### 31.4 残余风险与边界

- **同一 Windows 用户的恶意软件**：可以读取浏览器 Cookie、注入浏览器、读取进程内存或抢占启动 URL。HTTP 认证不能防御这一层；文档与界面不得声称“本机绝对安全”。
- **本地浏览器扩展/调试端口**：已认证页面的内容可被扩展读取；不应在共享/不受信任的浏览器配置中使用。
- **多用户**：`%LOCALAPPDATA%` 默认按用户隔离，但用户显式选择共享/同步目录时，其他可访问该目录的账户可能读取数据；应用不强制 ACL 收紧。
- **Cookie 非 Secure**：服务使用回环 HTTP，无法使用 `Secure` 属性；Cookie 只在 `127.0.0.1` 上有效，不跨网络发送。
- **进程运行期**：服务端会话无固定与空闲上限。常开浏览器使用无 Max-Age 的会话 Cookie，关闭重开由最多 400 天的持久 Cookie 支持。授权后加载控制台可重设浏览器保留期。浏览器配置、清除站点数据或自身的保留策略仍可删除凭证。泄露的凭证在实例存活期间可能有效；退出 LiveMemory 可使其失效。
- **真实浏览器自动打开/点击**：未在真实桌面交互中验收；自动化只验证了与浏览器相同的 HTTP 握手。

### 31.5 提权后的认证边界（RC0-ADMIN-MANIFEST，2026-11-14）

- 发布 EXE 恢复 `requireAdministrator`，双击时由 Windows 显示标准 UAC；程序不绕过、不关闭 UAC，用户拒绝即取消启动。
- 提权只改变进程令牌，不改变 API 认证：除 health/auth 外所有 `/api/*`（含 SSE）仍要求会话 Cookie；Bootstrap token 仍只在 URL fragment 与进程内存中，不进入查询串、日志或 runtime.json。
- Origin 同源、`Origin:null` 拒绝、跨站 `Sec-Fetch-Site` 拒绝、Host 严格校验与 CORS 策略全部保持；不存在因为管理员权限而放行的端点。
- 管理员权限会放大“本机同一用户进程能做什么”，但不会让 HTTP 调用绕过 Cookie。同一 Windows 用户的恶意软件仍是本地威胁，且可能继承提升后的令牌，因此不得把提权描述为安全增强。
- 用户拒绝 UAC 时 Windows 直接取消启动；程序没有“失败后降级为非提权运行”的隐藏路径。

## 32. 抖音登录凭据与公开数据（M2/M3，2026-11-15）

### 32.1 保存什么

- **匿名模式**：只保存公开直播间的聊天事件、昵称、稳定 UID（`user.id`）、主播身份与观看聚合；不需要账号。
- **登录模式（可选）**：
  - Cookie 保存在 `%LOCALAPPDATA%\LiveMemory\secrets\douyin-login.json` 与 `.douyin-key`，AES-256-GCM 加密，
    字段白名单（`sessionid`、`sessionid_ss`、`sid_guard`、`ttwid`、`passport_csrf_token`、`bd_ticket_guard_*` 等）。
  - 浏览器扫码使用**专用资料目录** `<数据目录>\runtime\douyin-browser-profile`，内含
    `.livememory-owned` 标记。它**不是**用户日常 Chrome/Edge 的资料目录；LiveMemory 不读取、不修改、
    不删除用户日常浏览器的 Cookie 数据库或配置。
  - 该专用目录是 Chrome/Edge 自己的会话数据；退出登录时程序先关闭本次浏览器，再尝试删除该目录。
- Cookie **不进入**：配置 JSON、日志、ZIP 分析包、数据库、备份、SSE 或 HTTP 响应；
  `/api/douyin/status` 只返回登录状态、显示名、保存/验证时间与是否保存，不返回 Cookie 值或二维码 token。

### 32.2 保护范围（如实说明）

- 保护目标：另一个 Windows 账户读取文件；误提交/误打包；日志泄漏。
- **平台 Cookie 与旧 AI 凭据文件不是 DPAPI**：同一 Windows 用户的进程可以读取密钥与密文；
  专用浏览器资料目录由 Chrome/Edge 自身的 DPAPI 保护，但同一账户的进程仍可能读取。用户显式选择
  共享/同步目录时，该目录的其他访问者也可能读取。**AI API Key 自 v0.19 起使用 Windows
  Credential Manager（DPAPI）**，不再是这条限制；旧 `ai-keys.json` 只保留为迁移来源/只读回退。
- 退出登录会删除 Cookie 文件并尝试删除专用浏览器资料目录；若浏览器仍占用目录而删除失败，界面/接口返回
  `locked`，加密 Cookie 仍会被清除，用户可关闭残留浏览器窗口后手动删除该目录。
- 登录验证调用 `https://www.douyin.com/aweme/v1/web/user/profile/self/`；只有平台返回
  `status_code=0` 且含用户信息才标记「已验证」。网络或平台拒绝导致无法确认时，状态为
  `saved_unverified`，不会把「Cookie 已保存」当作「登录成功」。

### 32.3 不会做什么

- 不上传 Cookie、弹幕或观众数据到 LiveMemory 开发者服务器；没有开发者运营的采集服务。
- 不绕过验证码、风控、登录或访问控制；不伪造 `a_bogus`/设备指纹，不注入 stealth 脚本，
  不启用 `--no-sandbox`/`--disable-web-security`/headless 登录。平台要求人工验证时，由用户在
  **官方浏览器页面**完成。
- 不读取用户日常浏览器的 Cookie 库；只读取 LiveMemory 自己启动的专用资料目录。
- 不把抖音币/钻石换算成人民币或主播收入；不把没有金额的礼物记为零元。

### 32.4 数据保留

- 抖音弹幕原文、展示标签与过期昵称按 30 天清理（`platform='douyin'` 独立 scope）；保留事件行、计数、稳定 UID。
- 清理发生在启动、场次结束与手动触发时；原文清理后 AI 证据明确标注不可用，不会伪造引用。
- 这与 Bilibili/YouTube/Twitch 的保留口径一致；不等同于完全删除个人数据。

---

## 33. 快手预览（v0.17.0 正式发布，2026-11-17）

### 33.1 访问状态

- **实时 H5 采集默认禁用**：快手平台条款禁止未经授权的自动采集，H5 `robots.txt` 为
  `Disallow: /`。未取得书面许可前，LiveMemory 不请求 `live.kuaishou.com` 或
  `livev.m.chenzhongtech.com`。
- 默认 `/api/kuaishou/connect` 在任何网络请求前返回 403 `KUAISHOU_AUTHORIZATION_REQUIRED`；
  `/api/kuaishou/room` 只做本地链接解析。
- 内部许可测试需同时设置 `LIVEMEMORY_KUAISHOU_H5_OPT_IN=1` 与
  `LIVEMEMORY_KUAISHOU_AUTHORIZATION_ACK=<引用>`；引用值不写日志、不进 API/数据库，
  该开关不代表产品能自动取得或验证授权。
- 不实现登录、扫码、签名、设备指纹、验证码、TLS 伪装、代理或浏览器中继。

### 33.2 身份与最小化

- 只映射 `comment`；`external_id=NULL`（H5 无消息 ID）；`source_quality=unknown`。
- 观众 ID 为会话内临时 `h5:<rawUserId>@<localSessionId>`，**不跨场合并**；昵称不是身份。
- 礼物/点赞不映射（`NOT-OBSERVED`）；不产生金额，不换算收入。

### 33.3 保留

- 快手弹幕原文与展示昵称按 30 天清理（`platform='kuaishou'` 独立 scope）；
  保留事件行、计数、会话内 ID 与分析结果。
- 清理发生在启动、场次结束与手动触发时；原文清理后 AI 证据明确标注不可用。
- 与既有平台口径一致；**保留聚合不等于完全删除个人数据**，用户应把数据目录视为敏感数据。

## 直播归档媒体与文本 AI

经用户确认处理权后，已记录 YouTube 场次可查询授权归档。提取器验证轨道关联并受来源、大小及时限约束。签名媒体地址不写入数据库或报告。音频与临时文件位于本机缓存，不进入备份。SQLite 中的原语字幕、识别检查点、报告、时间误差与译文随备份保存。平台聊天的 30 天原文清理没有清除字幕或音频，删除场次会关联清理已保存的语音数据和本机音轨。语音识别由本机 Whisper 完成。主动分析或翻译会向用户配置的文本 Provider 发送所需证据或文本。详见 [用户指南](guide/YOUTUBE_TRANSCRIPTS.md)。
