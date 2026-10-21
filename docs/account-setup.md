# 京漫头条账号服务配置与上线交接

更新：2026-10-20。**Task1–8、最终审查及F1/F2/F3/B1修复复审已闭合；15文件286测试、类型检查、变更lint、Cloudflare构建及相应实际预览验收通过，测试数据/私密文件已清理。正式登录待平台配置，尚未发布账号功能到生产。** 本文的已完成证据和待验收条件见[验收记录](account-acceptance.md)。

## 当前环境与开关

| 环境 | 网址/数据库 | 当前边界 |
| --- | --- | --- |
| 生产 | https://newsnow-zhangxiao.pages.dev/ ；D1 `newsnow-zhangxiao-db`，`5ee5b754-d0e0-4ad8-8916-a7e33a35d37b` | 保留已上线 `25624a6e`，生产配置 `ACCOUNT_ENABLED=false`；未迁移正式账号表，未写入模拟用户 |
| 账号预览 A | https://accounts-preview.newsnow-zhangxiao.pages.dev/ ，部署 `c1a2fa67` | 独立预览 D1；真实登录方式未配置，对公众隐藏登录入口 |
| 独立会话预览 B | https://accounts-device-b.newsnow-zhangxiao.pages.dev/ ，部署 `50c3c031` | 与 A 共用预览 D1 和预览加密密钥，每次部署使用自身的 `AUTH_BASE_URL` |
| 预览 D1 | `jingman-accounts-preview`，`79f203ee-910d-49d9-a837-98e0610a86f9` | 仅用于隔离验证；测试身份和会话是合成数据，不是实际手机号/微信登录 |

所有 D1 环境的绑定名均为 `NEWSNOW_DB`。生产和预览必须绑定各自数据库，不能仅凭名字相近选择目标。Cloudflare Pages 的 Preview 和 Production 配置也必须分别检查。

最终预览库清理后账号0、会话0、新闻cache26条；本地私密测试值已删除，Cloudflare加密预览Secret作为配置保留。三个测试标签已移除界面替身、观察器及调试覆盖，正常游客重载为401、入口隐藏、资讯正常。本地wrangler配置已恢复A，生产只读复核仍为`25624a6e`。

## 个人请求身份前置条件

`X-Account-Identity` 必须携带当前界面已确认的账号ID。服务端先用 HttpOnly Cookie 认证并选择账号，再比较此断言；缺失或不符返回 **412**，不含个人快照，不读取/修改个人数据、不清除会话Cookie，也不创建或发送绑定挑战。该请求头不能认证或选择数据所属账号。偏好/历史版本冲突仍为409，客户端仅在同一身份内合并明确意图。

适用接口：preferences GET/PATCH、history GET/POST、history/delete POST、有有效会话的 logout POST、phone bind send/verify 和 wechat bind start。手机号接口对现有有效Cookie也检查断言；游客或已过期/撤销Cookie仍可重新登录。`/session` 保留首次发现例外；微信绑定回调继续校验state中的原账号。

客户端收到412会丢弃旧账号队列/显示并重新确认会话，不把旧操作重试到新账号。`BroadcastChannel("jingman-account-identity")` 仅发送固定字符串 `identity-changed`；focus、pageshow、visibilitychange(visible)也重新确认。广播只是刷新提示，丢失时仍由每次请求的服务端断言保护。旧绑定表单的回调须符合原渲染代次；账号切换后不复用输入。游客/账号切换会重新恢复栏目，明确深链接及登录期间主动导航优先。

同账号两个独立Cookie会话与同源多个共享Cookie标签已分别完成对应预览验收；实际Cloudflare共享Cookie矩阵为8类身份不符412、微信未配置503，配置下全部九类身份保护另有真实H3/SQLite回归，详见验收记录。手机号浏览器Cookie在新发码时续期30分钟，复用合法随机值，保证已有未过期挑战仍可验证。同owner重新确认时表单保留但隐藏/禁用；B1真实DOM验收使用界面替身，未真实发送或绑定。

## 配置清单

以 [`server/account/config.ts`](../server/account/config.ts) 为准；可参考[无秘密值示例](account-env.example)。示例默认关闭，所有凭据为空，不包含可工作的示例密钥。

| 名称 | 配置位置/含义 |
| --- | --- |
| `ACCOUNT_ENABLED` | 普通变量；仅精确值 `true` 开启核心服务，未完成验收时生产保持 `false` |
| `AUTH_BASE_URL` | 普通变量；当前部署的完整站点源地址，如 `https://accounts-preview.newsnow-zhangxiao.pages.dev`；不得含路径、账号密码、查询或片段；公网必须 HTTPS |
| `AUTH_SECRET` | 加密 Secret；由运营者在本地安全生成的高熵随机值，UTF-8 至少32字节；服务器签名/HMAC用途，不能公开。A/B测试需相同预览值，生产使用独立值 |
| `SMS_SECRET_ID`、`SMS_SECRET_KEY` | 加密 Secret；腾讯云最小权限短信服务凭据 |
| `SMS_SDK_APP_ID` | 普通变量；短信应用的 SDK AppID |
| `SMS_SIGN_NAME` | 普通变量；已审核的签名文字，不是签名 ID |
| `SMS_TEMPLATE_ID` | 普通变量；已审核验证码模板 ID，当前实现只传一个6位数字变量 |
| `SMS_REGION` | 普通变量；默认 `ap-guangzhou`，应与实际选择一致 |
| `WECHAT_APP_ID` | 普通变量；审核通过的网站应用 AppID |
| `WECHAT_APP_SECRET` | 加密 Secret；该网站应用 AppSecret |
| `TURNSTILE_SITE_KEY` | 普通变量；站点公钥，手机号可用时才通过公开配置接口返回 |
| `TURNSTILE_SECRET_KEY` | 加密 Secret；Turnstile 服务端验证密钥 |

核心服务还要求合法 `AUTH_BASE_URL` 和足够长的 `AUTH_SECRET`。手机号方式要求五项短信配置和两项 Turnstile 配置齐全；微信方式要求两项微信配置齐全。缺少必需配置时对应 `methods` 为 `false`，不能发送短信或伪装成功；无可用方式且无已登录账号时隐藏入口。**配置存在不等于提供方服务已经验证可用。**

不在代码、Git、聊天、截图、URL、浏览器存储或普通日志中保存秘密值。`AUTH_SECRET` 还用于手机号身份索引等 HMAC，不能把直接换密钥当作无影响维护；已有真实账号后需先设计迁移与恢复方案。

## 运营者要完成的申请

1. 腾讯云：使用运营主体账号完成实名和所需资质，获得审核通过的短信签名、验证码正文模板、短信应用 ID、最小权限密钥及可用发送额度。模板必须匹配单个6位数字变量。参见[国内短信快速入门](https://cloud.tencent.com/document/product/382/37745)、[发送短信](https://cloud.tencent.com/document/api/382/55981)、[签名方法 v3](https://cloud.tencent.com/document/api/382/52072)。审核、运营商报备时间和费用由平台实际规则决定，本交接不承诺期限或费用，不代购、充值或发送短信。
2. 微信开放平台：申请并审核通过**网站应用**及微信登录权限，取得该应用 AppID/AppSecret；运营者确定最终正式域名，并在平台配置其获批准的授权回调域名。当前 `pages.dev` 地址不代表已获微信批准。本站固定回调路径为 `/api/account/wechat/callback`，使用 `snsapi_login`，不能替换成公众号/小程序凭据，不假设授权会返回手机号。参见[网站应用微信登录指南](https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html)。
3. Cloudflare Turnstile：创建覆盖实际验证域名的站点，取得 site key 和 secret key。服务端要求 hostname 与 `AUTH_BASE_URL` 主机名一致、action 为 `phone_login` 或 `phone_bind`；验证令牌300秒内有效且只可验证一次，每次发送或过期后重置组件。参见[服务端验证](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)。

## 安全写入 Cloudflare 配置

在 Cloudflare 控制台进入 **Workers & Pages → newsnow-zhangxiao → Settings → Variables and Secrets**，先明确选择 Preview 或 Production。普通变量按上表填写；秘密项选择加密 Secret 类型，通过运营者受保护的本机直接输入，勿发到聊天中。保存后**重新部署目标环境**才让新配置进入该部署；旧部署不会自动获得新值。

当前只有 Pages **Preview** 已配置加密 `AUTH_SECRET`，未配置真实 SMS、微信、Turnstile，生产密钥未配置。CLI 当前版本的 Pages secret 命令没有本次所需的预览选择参数，因此使用控制台明确区分环境；不要把一次默认 secret 写入误认为预览专属。

核对每次部署的源地址和 D1 绑定，尤其 A/B 分别使用自己的 `AUTH_BASE_URL`。可以读取 `/api/account/config` 检查公开 `enabled`、`methods` 和必要的 site key，响应绝不能包含服务端秘密值。账户接口应保持 `Cache-Control: no-store`；再抽查游客新闻正常。

## 数据库迁移、发布与回退

迁移文件为 `migrations/0001_accounts.sql`、`0002_phone_challenge_label.sql`、`0003_portal_layout.sql`，只增加账号表/索引、脱敏标签及自定义布局字段，不改新闻 `cache` 表。`0002`、`0003` 的原始 `ALTER TABLE` **不能反复手工执行**；用 Wrangler 迁移跟踪表判断待执行项。已有账号偏好缺少layout时沿用默认布局；用户明确保存后才写入新字段，旧代码可忽略该字段。

预览已通过三项迁移。后续操作先核对配置和目标，再查看迁移状态。例如（下列是交接操作说明，不应用到未核对的目标）：

```powershell
pnpm.cmd exec wrangler d1 migrations list jingman-accounts-preview --env preview --remote
pnpm.cmd exec wrangler d1 migrations apply jingman-accounts-preview --env preview --remote
```

未来生产上线按以下顺序执行，并留存不含凭据的输出：

1. 先完成真实提供方配置，在受控验证部署完成下文的真实登录、绑定和两设备验收；维持公开生产入口关闭。
2. 备份当前源码、受保护的部署配置，并先在本地隔离库验证迁移；保留已有的 `../backup/账号改造前_京漫头条源码_2026-10-20.zip` 和配置备份，配置备份不入 Git。
3. **生产 D1 先导出备份并确认命令成功/文件可用，再进行迁移。** 例如为输出选择唯一实际日期路径后执行 `pnpm.cmd exec wrangler d1 export newsnow-zhangxiao-db --remote --output ../backup/生产D1_启用账号前_YYYYMMDD.sql`。备份可能含真实用户数据，须受保护且不入 Git。
4. 确认目标 UUID 为 `5ee5b754-d0e0-4ad8-8916-a7e33a35d37b`，用 `d1 migrations list/apply newsnow-zhangxiao-db --remote` 跟踪应用待执行版本；不能复制预览库或预览测试身份到生产。已有新闻缓存须继续可读。
5. 用已核对的生产源地址、独立生产 Secret、两种真实提供方和生产 D1 构建部署；完成受控生产复核后，才公开启用生产入口。当前代码没有单独的“公开入口灰度”开关，受控验证部署需要另外限制访问，不能把 `ACCOUNT_ENABLED=true` 当作只允许测试人员。
6. 如影响游客资讯，先将账号开关置 `false` 并重新部署，或把 Pages 生产回退到已验证的 `25624a6e`。回退代码不删除账号表、不自动覆盖数据库或删除用户数据；需要数据恢复时另行评估备份和期间新增数据。

当前文档不授权购买、发短信、生产迁移或生产发布；这些操作仍须按实际条件和原任务授权执行。

## 真实服务验收清单

- [ ] 真实 Turnstile 服务端验证成功；错误主机/action、重复和过期令牌被拒绝。
- [ ] 用受控真实 +86 号码收取短信并登录，确认提供方逐号码返回 `Ok`、验证码一次消费、实际会话 Cookie 发放和重新载入；不得用固定万能码或合成会话代替。
- [ ] 真实微信官方授权成功/取消/错误返回均正确，回调后会话真实发放；使用浏览器返回/前进缓存（BFCache）后可再次发起，按钮恢复。模拟适配器测试与合成会话未证明这一实际流程。
- [ ] 实际两种身份相互绑定；已属于他人的身份拒绝绑定，不自动合并。授权前退出及账号切换不串号。
- [ ] 两台设备各自真实登录同一账号，关注、主题、上次栏目和阅读记录恢复；并发改关注保留各自明确意图，单删/清空后刷新不复活；退出只撤销当前会话，另一会话正常。
- [ ] 生产备份、跟踪迁移、游客新闻、同源边界、桌面及390px布局和回退路径通过受控复核；完成最终代码审查后再宣布正式登录可用。

保留真实验收结论与脱敏证据，不保存验证码、会话值、微信 code、访问令牌和服务密钥。真实短信不自动重试发送。

## 固定限制

会话30天；手机号仅中国大陆 +86；6位验证码5分钟、最多5次尝试、成功一次即消费。发送限制为同号码60秒1次/每小时5次/每日10次，同 IP 每小时20次/每日100次，全站每日500次，发送前原子占额；这些不是当前已开放发送的证明。

阅读历史只表示在本站点击原文，按 URL 去重，最多200条；时间采用服务器接收时间。请求标识回执保留24小时，不承诺超过24小时的重试去重；删除版本阻止旧请求恢复已删历史。游客不新增云端阅读记录；只保存关注、主题、上次栏目及点击记录，不长期保存搜索词。
