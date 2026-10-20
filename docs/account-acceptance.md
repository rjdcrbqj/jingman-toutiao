# 账号服务验收记录

更新：2026-10-20，最终产品代码 `db17175`。**已核实：Task1–8、全功能最终审查、F1/F2/F3范围复审及B1最小纠正复审均已闭合；15文件286测试、类型检查、变更lint、Cloudflare构建及相应预览验收通过，测试数据和私密文件已清理。正式登录仍待平台配置。** [配置与操作交接](account-setup.md)列明接口约定及下一步。实施账本、15项裁定、逐项报告和完整审查报告的长期归档为[账号实施审查记录_2026-10-20.zip](../../evidence/账号实施审查记录_2026-10-20.zip)；白名单归档已创建，控制者将纳入最终状态记录后删除临时工作目录，不要求该临时目录长期存在。

## 最终修复与实际验收

F1：账号专属请求先认证Cookie，再校验 `X-Account-Identity`，缺失/不符返回412，与版本409分开；旧账号意图不得重放到新账号。真实H3/SQLite、客户端传输及原生BroadcastChannel/EventTarget回归覆盖配置下九类入口、通知正常/丢失/延迟、发现会话后Cookie切换、旧绑定回调和同账号独立会话。提供方边界使用内存适配器，不调用真实服务。

实际Cloudflare的旧A界面/Cookie已为B矩阵中，**8类请求返回412**、无快照且no-store；微信发起因真实方式未配置返回**503**，B偏好/历史/会话均未变化。原始矩阵 `allIdentityRejected=false` 正是因为微信这一503，不是九类都返回412；配置可用时的微信身份保护由真实H3/SQLite回归证明。

F2：栏目按确认身份重新恢复；React实际预览已确认游客根路径→B的tech/浅色、旧A的finance→B的tech，以及已登录后显式finance深链接保持优先。F3：新发码续期浏览器Cookie30分钟并保留合法随机值；时间边界回归证明重叠有效挑战仍可验证，不代表真实短信已发送。

B1：同owner重确认保留AccountDialog子树/稳定key，loading或error期间隐藏且禁用个人内容，换owner、退出或关闭时销毁。定向React服务端渲染回归从2失败/1通过转为3通过；仅B1差异复审结论为ADDRESSED，无新增Critical/Important。另用**真实浏览器React DOM、仅界面替身（UI-only mock）**验证状态保留：替身覆盖公开配置、会话身份展示、Turnstile和短信挑战响应，未真实发短信、调用Turnstile或绑定。

真实DOM验收中，重确认前/中/后手机号输入框为同一节点，phone/code/challenge和倒计时保留，隐藏期间有hidden/inert，短信替身发送次数一直为1；真实鼠标提交保留的原challenge/code及身份头，返回预期mock400。确认失败的有效注入证据有failureCount=1、旧表单隐藏/inert且验证码保留；解除失败后重试恢复同一节点且不重发。确认owner变化则旧节点断开、表单和弹窗销毁。早期未能影响请求的harness probes不作为成功证据。

| 最终验收 | 结论 | 原始证据 |
| --- | --- | --- |
| 测试/类型/lint/构建 | 15文件286测试；B1完整类型检查、变更lint及最终Cloudflare构建均退出0 | [286项测试](../../evidence/accounts-final-B1-tests.log)、[类型检查](../../evidence/accounts-B1-typecheck.log)、[lint](../../evidence/accounts-B1-lint.log)、[构建](../../evidence/accounts-final-B1-build.log) |
| 共享Cookie旧界面保护 | 8类412、微信未配置503；B数据与会话保持 | [原始九类矩阵](../../evidence/accounts-shared-cookie-nine-routes.json)、[旧界面重新确认B](../../evidence/accounts-shared-cookie-old-ui-reconfirmed-B.json) |
| 正确身份数据通路 | A的6次调用均200/no-store，历史新增/清空成功、generation增加1 | [有效身份实测](../../evidence/accounts-final-valid-identity-data.json) |
| 栏目恢复/导航优先级 | 游客根路径恢复B.tech；A.finance切换B.tech；认证后直接finance保留 | [游客登录栏目](../../evidence/accounts-final-wave-guest-login-column-confirmed.json)、[切换B](../../evidence/accounts-shared-cookie-old-ui-reconfirmed-B.json)、[明确深链接](../../evidence/accounts-final-deeplink-confirmed.json) |
| B1界面替身状态保留 | 同节点、输入/挑战/倒计时保留，隐藏禁用，一次发送，原挑战提交mock400 | [重确认前](../../evidence/accounts-B1-ui-before-focus.json)、[期间](../../evidence/accounts-B1-ui-during-focus.json)、[之后](../../evidence/accounts-B1-ui-after-focus.json)、[提交原挑战](../../evidence/accounts-B1-ui-submit-retained-challenge.json) |
| B1失败/重试/换账号 | 失败隐藏且保留输入，重试原节点恢复，owner变化销毁 | [有效失败证据](../../evidence/accounts-B1-ui-failed-reconfirm-verified.json)、[重试](../../evidence/accounts-B1-ui-retry-finished.json)、[换账号销毁](../../evidence/accounts-B1-ui-account-change-destroys-form.json) |
| 最终真实账号窗截图 | 实际预览中脱敏合成账号A，已查看；此图未使用UI替身 | [桌面账号窗](../../evidence/accounts-final-profile-desktop.png) |
| 最终清理 | 账号0/会话0/cache26；两枚新fixture令牌扫描404份文件无匹配并已删除 | [库清理](../../evidence/accounts-final-B1-cleanup-verified.json)、[令牌扫描](../../evidence/accounts-final-token-scan.json)、[此前私密值清理](../../evidence/accounts-private-cleanup.json) |
| 三标签正常游客重载 | 清理UI替身/观察器/Cookie/调试覆盖后，最新Cv7脚本、会话401、methods false、入口隐藏且资讯正常 | [A](../../evidence/accounts-final-normal-guest-A.json)、[A2](../../evidence/accounts-final-normal-guest-A2.json)、[B](../../evidence/accounts-final-normal-guest-B.json) |

最终预览A为`c1a2fa67`、B为`50c3c031`；本地wrangler配置恢复A，生产只读复核仍为`25624a6e`，正式D1未改动。F4三项npm环境告警保留为非阻塞机器维护，不修改全局配置；实际构建成功，不把该告警写成运行时缺陷。

## 修复前验证证据

证据均位于当前项目上级的 `evidence/`，不包含可复用凭据。下列浏览器/D1结论依据控制者实际执行记录，合成身份只用于独立预览 D1。

| 项目 | 已核实结果 | 主要原始证据（相对本文） |
| --- | --- | --- |
| 静态与接口测试 | 修复前针对性13文件/239测试通过；完整类型检查退出0 | [测试日志](../../evidence/accounts-final-tests.log)、[类型检查](../../evidence/accounts-final-typecheck.log) |
| 构建与启动 | 修复自动导入形成的循环初始化后，Cloudflare 构建成功；全新脚本启动无异常、可显示资讯 | [构建日志](../../evidence/accounts-startup-fixed-build.log)、[真实启动](../../evidence/accounts-startup-browser-green.json) |
| 最终构建/检查 | 生成器格式修复后，全变更ESLint与Cloudflare重新构建均退出0 | [最终检查](../../evidence/accounts-final-lint.log)、[最终构建](../../evidence/accounts-final-build.log) |
| 迁移 | 仅预览 D1 应用0001/0002；Wrangler跟踪重复执行无待应用项 | [跟踪迁移](../../evidence/accounts-preview-tracked-migrations.log)、[重复迁移](../../evidence/accounts-preview-repeat-migrations.log) |
| 会话与边界 | 预置合成会话可在真实Cloudflare读取；JS不能读取HttpOnly会话，退出后401；跨站写403，个人接口拒绝请求指定账号 | [会话/退出](../../evidence/accounts-preview-logout-cookie.json)、[跨站边界](../../evidence/accounts-preview-cross-site-boundary.json)、[个人数据](../../evidence/accounts-preview-personal-initial.json) |
| 实际D1历史 | 写入、同请求幂等、单删、旧版本409、删后新点击、清空、刷新为空、旧DELETE405均通过 | [八项验收](../../evidence/accounts-preview-history-fixed-acceptance.json) |
| 两个独立会话 | A及另一主机上的独立令牌A2共享同一合成账号；从根路径恢复tech栏目/浅色/2个关注，中键打开原文并能在另一会话看见记录 | [从首页恢复](../../evidence/accounts-ui-second-session-home-restore.json)、[原文点击](../../evidence/accounts-ui-middleclick-record.json) |
| 删除与退出 | UI单删、确认清空、另一会话刷新为空；A退出401且游客无历史网络请求，A2仍200 | [单删](../../evidence/accounts-ui-single-delete.json)、[清空](../../evidence/accounts-ui-clear-confirmed.json)、[另一会话](../../evidence/accounts-ui-other-session-after-logout.json)、[游客点击](../../evidence/accounts-ui-guest-no-history.txt) |
| 账号隔离 | 切到合成账号B后，仅B的ithome关注、浅色、tech栏目和空历史，无A标签/历史 | [隔离](../../evidence/accounts-ui-account-B-isolation.json)、[B账号窗](../../evidence/accounts-ui-account-B-profile.json) |
| 桌面与手机 | 390×844浅色/深色账号窗及首页无横向溢出；桌面账号窗截图已检查 | [手机布局](../../evidence/accounts-ui-mobile-layout.json)、[深色布局](../../evidence/accounts-ui-mobile-dark-layout.json)、[浅色截图](../../evidence/accounts-profile-mobile-light.png)、[深色截图](../../evidence/accounts-profile-mobile-dark.png)、[桌面](../../evidence/accounts-profile-desktop.png) |
| 预览数据清理 | 验收后专用预览库账号0、会话0，新闻cache仍26条 | [清理后只读核验](../../evidence/accounts-preview-cleanup-verified.json) |
| 浏览器清理 | A/B清除测试Cookie、恢复缓存/Service Worker/焦点/视口设置、移除A观察器；正常重载后会话401、methods均false、入口隐藏且资讯正常 | [游客A](../../evidence/accounts-preview-clean-guest-A.json)、[游客B](../../evidence/accounts-preview-clean-guest-B.json) |

上表为修复前相应场景的历史证据，最终回归、构建和清理以本文前一表为准。此前构建生成的 `shared/updated-sources.ts` 缺少尾逗号，Task8已最小修复公共生成器并实际生成/检查通过，保留 `amz123`、`nowcoder` 的值与顺序。

## 已批准的实现裁定

- 微信发起使用 **POST `/api/account/wechat/start` `{purpose}` → `{url}`**，之后前端跳转官方地址；回调仍为 GET `/api/account/wechat/callback`。回到固定本站根路径，仅携带 `account=wechat-success|wechat-error|wechat-conflict`，不把会话、code或身份放入返回地址。
- 历史快照统一为 `{entries, historyVersion}`。新增为 POST `/api/account/history`；删除为 **POST `/api/account/history/delete` `{url?}` → `{historyVersion}`**，缺省url即清空。旧DELETE明确405且不读body：已证实锁定版本Nitro的Cloudflare适配器遗漏DELETE请求体，原实现会挂起；没有升级框架或更改迁移解决此问题。
- 偏好版本409仅重放用户的明确修改；关注以本次增删意图合并新服务器快照。历史删除后重新读取权威快照，并保护迟到读取不覆盖已经确认的新点击；退出/换账号按身份代次取消旧请求。相关竞态修复已分别审查。
- 0002为版本化迁移，不能重复原始ALTER。历史幂等回执只保留24小时，历史最多200条；正式库不使用预览合成身份。预览A/B共用专用D1/Secret，但部署源地址分别配置；生产保持`25624a6e`与账号关闭。

## 尚未证明与上线门槛

**证据不足，仍待运营者配置：** 腾讯云真实短信签名/模板/额度/SDK ID/密钥、微信审核通过的网站应用/登录权限/最终批准域名/凭据、Turnstile站点与密钥。申请入口、配置位置、受控验证和回退步骤见[配置指南](account-setup.md)。不要求在聊天粘贴秘密值，不承诺审核周期或费用。

合成会话证明的是现有Cookie读取、退出、同源边界、D1及UI同步；**尚未证明真实短信/微信登录、实际登录回调的Cookie发放、真实Turnstile验证及微信返回/前进缓存流程。** 提供方仅在测试中模拟，不能据此宣称正式登录可用。真实两种登录与绑定、真实两设备复核、生产导出备份与跟踪迁移及受控生产验收仍须通过，才公开启用生产入口。当前未发布账号功能到生产，生产D1未改动；分支按用户要求保留，未push、merge或创建PR。
