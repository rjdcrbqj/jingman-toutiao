# 京漫头条账号与个人记录实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为京漫头条增加真实手机号/微信登录和隔离的个人偏好、阅读记录同步。

**Architecture:** 现有Pages与D1继续提供资讯和个人数据服务；新增服务端会话和两种身份适配器。前端账号状态统一管理，游客关注与主题保持可用。服务未配置时关闭登录，不把模拟测试视为真实登录验收。

**Tech Stack:** React、TypeScript、H3、db0/D1、Web Crypto、腾讯云SMS、微信开放平台、Cloudflare Turnstile、Vitest；优先复用现有依赖。

**Spec:** `docs/superpowers/specs/2026-10-20-account-sync-design.md`（已获用户批准）。

**最终修复补充（2026-10-20）：** 全分支审查提出的F1/F2/F3合并为一次修复；账号请求身份断言、跨标签/页面恢复确认、栏目身份生命周期与验证码浏览器Cookie续期已实现。本地14文件283测试、完整类型检查及本轮变更lint通过；新修复范围复审、Cloudflare构建和实际同源预览仍待控制者执行。F4全局npm环境维护不在本波范围。详见 `final-fix-report.md` 和 `docs/account-acceptance.md`。

**修复前执行状态（2026-10-20，历史记录）：** Task1–7及必要修复已逐项独立审查；隔离Cloudflare预览实际D1、两独立会话同步/隔离/退出、390px布局通过。最终13文件239测试、完整类型检查、全变更lint及Cloudflare构建通过；预览合成账号/会话已清空、新闻cache保留，浏览器测试状态恢复后游客重载正常。Task8文档与公共生成器尾逗号格式修复已实施；私密本地文件清理、Task8/全分支审查由控制者收尾。真实SMS/微信/Turnstile配置与真实登录、BFCache流程及生产启用尚未完成。实施历史和审查证据以执行账本为准，不把下方原计划复选框当作当前状态；交付见`docs/account-setup.md`、`docs/account-acceptance.md`。

## Global Constraints

- 两种登录方式，验证后可绑定同一账号；不自动合并两个已有账号。
- 保存关注平台、明/暗/自动主题、上次栏目及最近200条点击原文记录；不长期保存搜索词。
- 中国大陆+86手机号；验证码5分钟有效、最多5次尝试、成功仅一次。
- 同号码60秒1次、每小时5次、每日10次；同IP每小时20次、每日100次；全站每日500次。
- 会话30天，Secure、HttpOnly、SameSite=Lax；变更请求校验同源。
- 敏感值不放进源码、URL、localStorage、日志或交付证据。
- 正式D1先备份；只新增独立表，新闻cache与游客资讯保持可用。
- 未取得正式服务配置前，允许本地/独立预览测试，不发布不可用登录入口，不在正式库创建测试用户。
- 当前所有未提交的京漫头条和AMZ123改动均须保留。执行前按worktree技能检查隔离情况，避免从缺少现有改版的上游版本开始。

## Review Focus

1. 微信/短信“身份绑定”与“登录”目的混用：任务3、4分别测试绑定必须有有效发起会话，且回调状态不得互换。
2. 多设备同时改关注：任务5测试旧版本收到409，重新拉取后仅重放明确修改，不能用默认值覆盖。
3. 退出时请求仍在途中：任务6测试旧会话响应和未完成上传不进入下一个账号。
4. 重试写入导致历史复活：任务5测试清空后重新打开设备不上传旧快照，重复请求标识不生成新记录。
5. 公网预览误开短信：任务2、3、8测试缺少任一必需配置时不可发送，真实密钥不进入公开响应。

## 文件与接口分工

- `shared/account.ts`：公共类型、输入校验和偏好合并。
- `server/account/store.ts`、`migrations/0001_accounts.sql`：D1持久化和原子操作。
- `server/account/config.ts`、`security.ts`、`session.ts`：可用性、密码学、同源与会话。
- `server/account/providers/tencent-sms.ts`、`turnstile.ts`、`wechat.ts`：第三方公开协议适配。
- `server/account/phone.ts`、`wechat-flow.ts`：验证码和授权业务。
- `server/api/account/**`：对外接口，个人数据只从会话获取用户ID。
- `src/hooks/useAccount.tsx`、`src/components/account/**`：账号状态、登录窗和个人记录界面。
- `src/components/portal/{index,feed,widgets}.tsx`、`src/hooks/{useSync,useLogin,useDark}.ts`：接入现有页面、游客状态与点击记录。
- `test/account-*.test.ts`：下列任务各自拥有的回归与集成测试；SQLite测试库只在内存/本地使用。

## Task 1：公共数据与数据库边界

状态：已完成并通过独立审查，提交2336e6b；执行证据保存在本计划的SDD记录目录。

**Files:** 新建`shared/account.ts`、`server/account/store.ts`、`migrations/0001_accounts.sql`、`test/account-store.test.ts`、`test/account-data.test.ts`。

**Interfaces:**
- `AccountPreferences = { focus: SourceID[], theme: "dark"|"light"|"auto", column: ColumnID }`。
- `PreferencesSnapshot = { preferences: AccountPreferences, version: number }`。
- `ReadingInput = { requestId: string, historyVersion: number, sourceId: SourceID, title: string, url: string }`；`ReadingEntry = Omit<ReadingInput, "historyVersion"> & { viewedAt: number }`。
- `AccountStore(db: Database)`提供账号、身份、会话、验证码、state、偏好、历史和限额的SQL操作；所有账号数据方法显式接受服务端识别出的`accountId: string`。
- `validatePreferencesPatch(value: unknown): Partial<AccountPreferences>`；`validateReadingInput(value: unknown): ReadingInput`拒绝非法来源/栏目、非http(s)网址、超长标题与无效请求标识。

- [ ] 先写失败测试：迁移重复执行；保留原cache；账号A/B数据隔离；非法来源、协议和过大输入拒绝。
- [ ] 运行`pnpm.cmd exec vitest run test/account-store.test.ts test/account-data.test.ts`，确认新增行为缺失导致失败。
- [ ] 建立spec中的8张表和唯一索引，所有SQL使用绑定参数。SQLite执行真实SQL测试，不只模拟数据库返回值。
- [ ] 相同命令通过，检查D1适配返回结构和SQL语法。只提交本任务文件。

## Task 2：配置、会话和同源保护

状态：已完成并通过独立审查，提交140f03d；Task8已验证Cloudflare合成会话读取/退出与HttpOnly边界，真实登录Cookie发放仍待提供方配置。

**Files:** 新建`server/account/{config,security,session}.ts`、`server/api/account/{config.get,session.get,logout.post}.ts`、`test/account-session.test.ts`；修改`server/middleware/auth.ts`、旧`server/api/{login,enable-login}.ts`、`server/api/oauth/github.ts`及`server/api/me/sync.ts`。

**Interfaces:**
- `getAccountConfig(): AccountConfig`读取`ACCOUNT_ENABLED`、`AUTH_BASE_URL`、`AUTH_SECRET`、`SMS_*`、`WECHAT_*`、`TURNSTILE_*`配置；`publicAccountConfig()`仅返回实际可用方法及公开站点密钥。
- `requireAccount(event: H3Event): Promise<{ id: string }>`从Cookie与D1取得账号；`assertSameOrigin(event: H3Event): void`保护所有写请求。
- `createAccountSession(event: H3Event, accountId: string): Promise<void>`、`revokeAccountSession(event: H3Event): Promise<void>`。
- `GET /api/account/session`返回当前账号及绑定方式/脱敏标签，未登录返回401；所有账号响应禁止缓存。

- [ ] 先写失败测试：Cookie属性、30天过期、退出失效、篡改/缺失会话、跨站写请求、配置缺失、密钥不泄露。
- [ ] 运行`pnpm.cmd exec vitest run test/account-session.test.ts`确认失败。
- [ ] 使用Web Crypto随机令牌和SHA-256/HMAC；会话只存摘要。禁用旧GitHub及旧同步入口，资讯接口不再因缺少GitHub密钥被禁用。
- [ ] 验证上述测试及现有`test/portal.test.ts`通过，只提交本任务文件。

## Task 3：手机号验证码和发送限额

状态：已完成并通过独立审查（含修复，至e24cc1e）；另增0002迁移以单独保存脱敏号码标签，已在预览跟踪应用。真实短信服务尚未配置。

**Files:** 新建`server/account/providers/{tencent-sms,turnstile}.ts`、`server/account/phone.ts`、`server/api/account/phone/{send.post,verify.post}.ts`、`test/account-phone.test.ts`、`test/account-providers.test.ts`。

**Interfaces:**
- `sendSms(phone: string, code: string): Promise<void>`调用腾讯云SMS 2021-01-11版`SendSms`，仅当发送状态为Ok时成功，采用官方TC3签名与一次发送策略。
- `verifyTurnstile(token: string, ip: string): Promise<void>`服务端验证有效性及预设hostname/action，不接受客户端自报通过。
- `sendPhoneChallenge(input: { phone: string, turnstileToken: string, purpose: "login"|"bind" }, context: PhoneContext): Promise<{ challengeId: string, retryAfter: number }>`。
- `verifyPhoneChallenge(input: { challengeId: string, code: string }, context: PhoneContext): Promise<{ accountId: string }>`；绑定目的与发起账号写在challenge中，由服务端校验。

- [ ] 先写失败测试：真实SQL并发限额、单次消费、5次失败后拒绝、5分钟过期、超限返回429、无配置不发送、绑定冲突返回409、无会话不能绑定。
- [ ] 运行`pnpm.cmd exec vitest run test/account-phone.test.ts test/account-providers.test.ts`确认失败。
- [ ] 实现号码标准化、脱敏标签、HMAC身份与验证码、原子占额/消费及发送失败状态。按spec精确应用全部限额；第三方请求不输出密钥或验证码。
- [ ] 用可注入的第三方适配器验证业务与签名，测试禁止真实发短信；全部通过后只提交本任务文件。

## Task 4：微信授权与身份绑定

**Files:** 新建`server/account/providers/wechat.ts`、`server/account/wechat-flow.ts`、`server/api/account/wechat/{start.post,callback.get}.ts`、`test/account-wechat.test.ts`。

**Interfaces:**
- `startWechat(event: H3Event, purpose: "login"|"bind"): Promise<string>`返回官方授权网址；只使用预设回调网址，随机state与浏览器nonce绑定，10分钟有效。
- 发起接口使用`POST /api/account/wechat/start`，同源校验后接收`{purpose}`、返回`{url}`；前端再跳转官方授权地址，避免GET请求不带Origin导致合法请求失败。
- `finishWechat(event: H3Event, code: string, state: string): Promise<string>`一次性校验state后换取OpenID，登录创建会话或绑定当前账号，再回到固定站点路径。
- `exchangeWechatCode(code: string): Promise<{ openId: string, unionId?: string }>`在服务端处理微信错误响应，不依赖手机号或必须有UnionID。

- [ ] 先写失败测试：state错误、过期、重放、跨浏览器、目的混用、账号退出后的绑定、已属于他人的身份和微信接口拒绝。
- [ ] 运行`pnpm.cmd exec vitest run test/account-wechat.test.ts`确认失败。
- [ ] 接入官方qrconnect和token接口；业务验证使用注入的身份提供方，数据库操作保持真实；成功/失败都回到固定本站入口，成功URL不携带会话或个人信息。
- [ ] 测试通过后只提交本任务文件。

## Task 5：偏好版本和阅读历史

**Files:** 新建`server/api/account/{preferences,history}.ts`、`test/account-sync.test.ts`、`test/account-history.test.ts`；修改`shared/account.ts`。`server/account/store.ts`已有任务1验证的SQL，复用即可，仅在实际缺少能力时修改。

**Interfaces:**
- `GET /api/account/preferences -> PreferencesSnapshot`；`PATCH`接收`{ version: number, patch: Partial<AccountPreferences> }`，原子版本不符返回409及最新快照。
- `GET /api/account/history -> HistorySnapshot { entries: ReadingEntry[], historyVersion: number }`；`POST`接收`ReadingInput`，服务端取时间，按网址更新、按requestId幂等并裁剪200条；`POST /api/account/history/delete`接收`{ url?: string }`，省略url表示清空，更新并返回historyVersion。统一沿用任务1已建立的`entries`字段。新增`server/api/account/history/delete.post.ts`；旧DELETE明确405且不读取body。原因是锁定的Nitro Cloudflare适配器不转发DELETE请求体，真实预览已验证会挂起。
- `mergePreferences(snapshot: PreferencesSnapshot, patch: Partial<AccountPreferences>): AccountPreferences`只应用明确改动。

- [ ] 先写失败测试：两个账号不可互读；旧版本409；同时修改保留明确意图；201条裁成200；相同URL只保留最近；同requestId重试不改变时间；清空/单删后旧请求不会复活历史。
- [ ] 运行`pnpm.cmd exec vitest run test/account-sync.test.ts test/account-history.test.ts`确认失败。
- [ ] 实现经过校验的账号数据接口及真实SQL。历史写入、清空与幂等处理使用服务端删除标记/账号历史版本，阻止旧写入在删除之后重新生效；版本随读取响应传给新点击写入。删除之前发起的写入携带旧版本时拒绝，不自动重放。
- [ ] 测试通过后只提交本任务文件，确认任务1公共历史类型与接口一致。

## Task 6：前端账号状态、迁移和同步

**Files:** 新建`src/hooks/useAccount.tsx`、`src/account/client.ts`、`shared/account-client-state.ts`、`test/account-client-state.test.ts`；修改`src/hooks/{useSync,useLogin,useDark}.ts`、`src/atoms/primitiveMetadataAtom.ts`、`src/routes/__root.tsx`。

必要兼容适配：`src/hooks/useRefetch.ts`移除旧登录刷新门禁，`src/components/column/card.tsx`删除读取/发送旧JWT头；不扩展旧布局。

**Interfaces:**
- `AccountProvider`统一生命周期；`useAccount()`返回`status`、`user`、`config`、`syncStatus`、`loginPhone`、`startWechat`、`logout`、`updatePreferences`、`recordReading`、`loadHistory`、`deleteHistory`。
- 客户端状态区分`guest|loading|authenticated|error`；加载云端前禁止上传；每次身份切换增加generation并中止旧请求。
- 游客关注和主题单独保留；新账号首次导入需显式选择；不把旧账号数据当作游客导入候选。
- 关注切换的409重放保存本次明确新增/取消来源的意图，按修改前快照计算增删后应用到最新快照，保留另一设备无关的关注变化；主题/栏目只重放明确字段。

- [ ] 先写失败测试：空设备不覆盖云端；明确游客导入；409刷新重放；网络错误保留待同步提示；退出期间迟到响应被丢弃；A退出后B无A的记录。
- [ ] 运行`pnpm.cmd exec vitest run test/account-client-state.test.ts`确认失败。
- [ ] 实现状态机和统一Cookie请求，停止旧JWT/localStorage登录流程；只清理本站账号相关存储，不调用localStorage.clear()。
- [ ] 测试通过、类型检查通过后只提交本任务文件。

## Task 7：登录窗、账号窗及原文点击

**Files:** 新建`src/components/account/{index,login,profile,history,turnstile}.tsx`、`src/components/account/account.css`；修改`src/components/portal/{index,feed,widgets,dialog}.tsx`。

**Interfaces:**
- `AccountButton`在服务可用时显示登录/账号入口；`AccountDialog`提供验证、绑定、同步状态、游客导入及历史删除。
- 原文链接`onClick`/`onAuxClick`记录正常点击与中键点击，不拦截跳转、不上传游客浏览。
- 未配置方式显示简短可理解状态；正式环境无可用登录方式时隐藏账号入口。

- [ ] 以任务6已测试状态机驱动界面，不为纯排版重复写镜像测试。
- [ ] 登录窗使用手机号、验证码、官方微信授权按钮和Turnstile；个人窗展示脱敏身份与最多200条历史。
- [ ] 增加准确的隐私说明；在独立预览使用两会话测试账号隔离、关注/主题恢复、历史清空、退出及390px布局。
- [ ] 真实鼠标操作按Kimi偏好执行；保留截图及接口证据，最终只提交本任务文件。

## Task 8：部署、配置清单与最终验收

**Files:** 新建`docs/account-setup.md`、忽略真实值的配置示例；更新当前项目`task_plan.md`、`progress.md`、`findings.md`和evidence。

必要范围补充：修复`scripts/source.ts`输出TypeScript数组缺尾逗号的格式问题，并重新生成`shared/updated-sources.ts`；保持来源ID、值和顺序不变。此修复避免构建后重复产生lint失败，不改来源逻辑、排序或日期算法。实际生成及两文件lint退出0；控制者最终全变更lint和Cloudflare构建也均退出0，日志为`../evidence/accounts-final-lint.log`、`accounts-final-build.log`。

- [ ] 建立当前源码备份，迁移先本地验证；实际运行全部`test/account-*.test.ts`和现有3个针对性测试文件，记录通过数量。
- [ ] 运行`pnpm.cmd run typecheck`、改动文件ESLint、`CF_PAGES=1 pnpm.cmd run build`，以真实退出码和输出判断。
- [ ] 使用隔离的账号预览D1测试Cookie、授权边界和新闻接口，禁止在正式库造模拟用户；完成独立代码审查并处理重大问题。
- [ ] 将账号未配置时关闭的版本交付预览；列清运营者需申请的腾讯云签名/模板、微信网站应用/回调域名及密钥配置位置，不要求在聊天粘贴密钥。
- [ ] 配置就绪后，正式D1导出备份并执行新增迁移，受控验证真实短信与微信登录及两设备同步，再启用生产入口。
- [ ] 真实服务未就绪则把状态标为“代码/预览完成，正式登录待平台配置”，保留未完成验收项；不得宣称全部完成。

## 实施方式与审阅

建议由当前助手在本会话逐项实施：共享接口较多，保持上下文有利于避免前后端不一致；末尾安排一次独立审查。
另一选择是每项交给不同子代理实现并逐项独立审查，成本更高，隔离检查更多。
用户已审阅通过，选择多子代理逐项实施与独立审查，并确认在当前功能分支先备份再开发。执行中的逐项状态与裁定以`.superpowers/sdd/2026-10-20-account-sync/progress.md`为准。
