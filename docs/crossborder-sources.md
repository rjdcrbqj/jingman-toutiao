# 跨境资讯来源

2026-10-22 接入四个通过 Cloudflare 匿名实测的公开来源。

| 来源 | 获取入口 | 更新间隔 | 能力 |
|---|---|---|---|
| 雨果跨境 | https://www.cifnews.com/ | 30 分钟 | 首页公开最新文章标题、日期、短摘要 |
| 跨境知道 | https://www.ikjzd.com/ | 30 分钟 | 首页公开最新文章标题、日期、短摘要 |
| Marketplace Pulse | https://www.marketplacepulse.com/articles/recent.atom | 1 小时 | 官方 Atom 英文分析；只有更新时间时明确标注 |
| 商务部 | https://www.mofcom.gov.cn/zcfb/index.html | 1 小时 | 政策列表标题、分类、发布日期和原文 |

在「管理平台／添加栏目」可以选择这些来源。在个性化主题中，选择全部平台会自动包含新增来源；指定平台的主题需自行勾选。四来源会自动获取最新资讯并匹配包含词、排除词和时间范围，不依赖「同时匹配其他平台现有资讯」开关。它们不是站内全文搜索，不保证历史内容覆盖。Marketplace Pulse 采用英文原文，可添加 Amazon、TikTok、e-commerce 等关键词。

没有匹配内容的顶部平台自动隐藏，不改写已保存的配置。真实发布日期无法确认的条目放在日期未知区，不用抓取时间补造。仅支持预先指定的官方域名与文章路径，拒绝外链、实体定义、损坏订阅和无效页，摘要只保留最多 200 字纯文本。沿用现有来源缓存和失败回退，无数据库迁移。

暂不启用：亿邦动力直接获取返回 HTTP 403；Shopee 公开新闻接口返回 code 1007「not allowed region」；雨果关键词搜索返回 WAF 校验页。浏览器能读页面不能证明 Cloudflare 运行时可用，因此不新增这些受限接口或空平台，不使用个人 Cookie。此前待启用的博查和账号登录保持关闭。

新增订阅优先加载，单个来源等待最多30秒；超时会取消该请求、显示可重试状态并继续其他平台，切换主题也会立即结束原队列。避免个别搜索上游不返回时拖住后续资讯。

新增验收：test/crossborder-sources.test.ts、test/crossborder-parsers.test.ts，以及test/topic-client.test.ts的超时/取消回归；发布工具已包含这些检查。
