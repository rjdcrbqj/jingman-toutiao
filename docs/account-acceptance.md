# 账号服务验收记录

更新：2026-10-20。**已核实：最终审查 F1/F2/F3 的本地修复与14文件283测试、完整类型检查和本轮变更lint。待完成：本修复范围复审、新Cloudflare构建与实际同源共享Cookie预览、真实提供方和生产启用。** 上轮代码检查点和预览证据仍是历史场景的有效记录，不能替代新修复验收。[配置与操作交接](account-setup.md)列明接口约定及下一步。完整修复记录见 `.superpowers/sdd/2026-10-20-account-sync/final-fix-report.md`。

## B1最小纠正（后续范围复审待完成）

F1/F2/F3范围复审判定原项已解决，但发现同账号页面恢复会卸载绑定表单的B1。现已仅修正AccountDialog：同owner重确认时保留子树/稳定key，loading或error期间隐藏且禁用个人内容；换owner、退出或关闭时销毁。实际AccountDialog React服务端渲染路径与真实controller的3项定向回归从2失败/1通过转为3通过，完整类型检查与两文件lint退出0；没有重跑此前283项或CF构建。SSR证明子树连续性/属性和控制器边界，不代表浏览器中phone/code/challenge/倒计时状态已实测保留。该真实UI验收、新构建及仅B1差异复审仍由控制者完成。日志为`../evidence/accounts-B1-{red,green,typecheck,lint}.log`，报告为SDD目录的`B1-fix-report.md`。

## 本次合并修复波次

F1：每个账号专属请求先认证Cookie，再校验 `X-Account-Identity`，缺失/不符为412；与版本409分开，旧账号意图不得重放到新账号。真实H3/SQLite、真实客户端传输及原生BroadcastChannel/EventTarget覆盖所有九类入口、通知正常/丢失/延迟、session发现与个人读取间Cookie切换、旧绑定回调、同账号独立会话及有效绑定。外部短信/Turnstile/微信边界为内存适配器，未调用真实提供方。

F2：实际控制器订阅驱动useSync所用的栏目生命周期入口，覆盖游客首页→A.finance→退出→B.tech、显式深链接、登录期间导航和普通刷新不反复跳转。React实际绘制/路由接线仍待新预览，未把该测试称作浏览器验收。

F3：模拟时间推进至原Cookie到期附近，新挑战续期但保持浏览器随机值，原30分钟期限之后仍可完成两个重叠且有效的挑战。F4三项npm环境告警继续作为非阻塞机器维护，不改全局配置。

本次本地原始日志：[283项测试](../../evidence/accounts-final-wave-tests.log)、[完整类型检查](../../evidence/accounts-final-wave-typecheck.log)、[本轮变更lint](../../evidence/accounts-final-wave-lint.log)，三者退出0。旧239项日志和构建列于下表，仅代表修复前代码。新构建、实际共享Cookie两存活标签、栏目/旧绑定界面及范围复审由控制者补充，当前未认定通过。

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

上一轮预览合成账号和会话已清除；本次新修复的预览fixture和最终清理由控制者管理，结论以新的验收账本为准。私密本地文件的清理亦以控制者记录为准；本记录未将待收尾事项标成通过。此前全变更 lint 仅发现构建生成的 `shared/updated-sources.ts` 缺少尾逗号；Task8最小修复公共生成器并重新生成，保留 `amz123`、`nowcoder` 的值与顺序。实际运行 `pnpm.cmd exec tsx ./scripts/source.ts` 和 `pnpm.cmd exec eslint scripts/source.ts shared/updated-sources.ts` 均退出0；未重复运行239项测试。控制者在修复后完成最终全变更lint和Cloudflare构建，均退出0。

## 已批准的实现裁定

- 微信发起使用 **POST `/api/account/wechat/start` `{purpose}` → `{url}`**，之后前端跳转官方地址；回调仍为 GET `/api/account/wechat/callback`。回到固定本站根路径，仅携带 `account=wechat-success|wechat-error|wechat-conflict`，不把会话、code或身份放入返回地址。
- 历史快照统一为 `{entries, historyVersion}`。新增为 POST `/api/account/history`；删除为 **POST `/api/account/history/delete` `{url?}` → `{historyVersion}`**，缺省url即清空。旧DELETE明确405且不读body：已证实锁定版本Nitro的Cloudflare适配器遗漏DELETE请求体，原实现会挂起；没有升级框架或更改迁移解决此问题。
- 偏好版本409仅重放用户的明确修改；关注以本次增删意图合并新服务器快照。历史删除后重新读取权威快照，并保护迟到读取不覆盖已经确认的新点击；退出/换账号按身份代次取消旧请求。相关竞态修复已分别审查。
- 0002为版本化迁移，不能重复原始ALTER。历史幂等回执只保留24小时，历史最多200条；正式库不使用预览合成身份。预览A/B共用专用D1/Secret，但部署源地址分别配置；生产保持`25624a6e`与账号关闭。

## 尚未证明与上线门槛

**证据不足，仍待运营者配置：** 腾讯云真实短信签名/模板/额度/SDK ID/密钥、微信审核通过的网站应用/登录权限/最终批准域名/凭据、Turnstile站点与密钥。申请入口、配置位置、受控验证和回退步骤见[配置指南](account-setup.md)。不要求在聊天粘贴秘密值，不承诺审核周期或费用。

合成会话证明的是现有Cookie读取、退出、同源边界、D1及UI同步；**尚未证明真实短信/微信登录、实际登录回调的Cookie发放、真实Turnstile验证及微信返回/前进缓存流程。** 提供方仅在测试中模拟，不能据此宣称正式登录可用。真实两种登录与绑定、真实两设备复核、生产导出备份与跟踪迁移、本次修复范围复审均须通过，才公开启用生产入口。当前未发布账号功能到生产，生产D1未改动。
