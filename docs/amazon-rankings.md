# 亚马逊每日榜单

在「选品分析」点击「亚马逊每日榜单」。新版榜单以 Home & Kitchen → 二级类目 → 三级类目为路径，每个三级类目分别读取 Amazon 畅销榜和新品榜的原榜第 1–3 名。点击三级类目路径可打开对应的 Amazon 原榜。常用筛选可直接选择三级类目，组合条件同时生效。历史日期显示当时的全层级畅销榜和家居新品总榜。详情显示工作簿字段，下载提供所选日期和榜单的完整含图工作簿。

- 初次导入使用 `scripts/amazon/snapshot.py --best <畅销榜.xlsx> --new <新品榜.xlsx> --day YYYY-MM-DD --output <临时SQL>`。保留原始 Excel 字节。部署到独立预览库验证后，再导入正式库。
- 每日入口是 `node scripts/amazon/daily.mjs <本机config.json>`，`--preview` 使用预览库。配置记录 Python、ego、本机数据路径和两份起始 Excel 路径，运行使用 Wrangler 现有登录。任务设置在「任务计划程序」的 `Jingman Amazon Daily Rankings`。
- 榜单和详情从 ego 的 Amazon 会话读取，四路榜单请求和最多两页详情按阶段串行执行。商品字段优先使用 Amazon，同 ASIN 的卖家精灵面板用来补查。已有资料保留原来源，缺失留空。三级类目覆盖明显下降或图片覆盖低于 95% 时保留最近成功发布的两份文件。每日原始证据和日志保存在 `%LOCALAPPDATA%/JingmanAmazonDaily/runs`。
- D1 按日期保留榜单及含图 Excel。工作簿下载按文件标识和分块顺序流式返回。数据库存储预算为 500 MB，达到 80% 时榜单页面持续显示提醒，Windows 采集任务会在容量检查后弹窗，确认后本轮阈值提醒结束。阈值提醒不会删除历史。
