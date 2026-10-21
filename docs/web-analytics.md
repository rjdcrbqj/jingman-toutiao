# 访问统计

Cloudflare Pages 项目 newsnow-zhangxiao 已启用内置 Web Analytics。Cloudflare 在部署后的 HTML 响应中自动插入统计脚本，无需另外添加脚本或密钥。

查看入口：Cloudflare → Workers 和 Pages → newsnow-zhangxiao → 指标 → 查看 Web Analytics。也可直接打开[本站统计](https://dash.cloudflare.com/6ed2d090c43173f123aef2904b2477ad/web-analytics/overview?siteTag~in=e7758aa5b3ed4164983a592ff5352e61)。需要登录运营者 Cloudflare 账号。

- 页面浏览量：网页浏览次数，同一人可以产生多次。
- 访问次数（Visits）：从其他网站或直接链接进入的访问行为；一次访问可包含多个页面浏览。不能视为去重后的人数或访客名单。
- 可按时间范围、页面、来源、国家/地区和设备等维度查看匿名汇总。
- 官方目前允许查看过去六个月的数据；启用前的访问无法补录，浏览器拦截脚本或网络失败可能使数据减少。

首次启用时，旧版离线缓存仍含未注入脚本的HTML。因此将Workbox缓存名称改为jingman-web-analytics，使已有客户端在应用更新后重新缓存含统计脚本的页面。后续若切换统计设置，也需检查旧客户端缓存，不能只检查新请求HTML。

停用：在同一Pages项目的指标页点击Web Analytics“禁用”，再通过发布工具发布，并同步检查/更新离线缓存。该设置在Cloudflare账户中，代码回滚不会自动切换统计开关。未启用额外收费产品或记录个人访客明细。

官方依据：[Pages启用方式](https://developers.cloudflare.com/pages/how-to/web-analytics/)、[指标口径](https://developers.cloudflare.com/web-analytics/data-metrics/high-level-metrics/)、[数据保留与常见问题](https://developers.cloudflare.com/web-analytics/faq/)。
