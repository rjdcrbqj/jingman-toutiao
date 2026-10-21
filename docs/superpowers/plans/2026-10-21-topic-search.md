# 个性化主题与公开搜索实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. User explicitly requested implementation on 2026-10-21; execute inline without another design/plan approval loop.

**Goal:** 用户自定义主题、包含/排除词、平台和时间范围；筛选所有现有来源，并接入真实可用的公开主动搜索。
**Architecture:** 主题配置独立浏览器存储，保留旧layout不变；独立服务器搜索适配器/缓存/短期D1限流；主题界面嵌入现有Portal，离开后原行为恢复。
**Tech Stack:** React、TypeScript、Nitro/H3、Cheerio、D1、Vitest；不新增产品依赖。
**Spec:** ../specs/2026-10-21-topic-search-design.md

## Global Constraints
- 沿用ui/jingman-portal，已有GitHub源码/部署备份不覆盖；线上改造前f7490b2a。
- 不读取个人平台Cookie、不购买接口、不启用账号；知乎/微博只展示官方授权待配置及站外入口。
- 独立存储jingman-topic-settings-v1；12主题/20包含词/20排除词，每词40字符。
- 全平台筛选不受旧栏目24来源上限影响；加载分批并发2，不把某平台失败当全局失败。
- 真实云端验证后才标自动搜索；若候选全失败，按用户“先做能做的”发布主题筛选并清楚说明自动搜索未就绪（用户最新范围覆盖旧规格整批不发布条件）。
- 第一版浏览器保存，不声称已做账号主题同步。

## Review Focus
- 输入空词/大小写/重复/控制字符，保存拒绝无效且不覆盖原数据。
- 上游登录/验证页不是成功空结果；有缓存明确陈旧时间。
- 主题切换、删除和快速改关键词时旧请求不能覆盖新主题。
- 未知时间不伪装近期，相关与最新排序不捏造跨站热度。
- 旧偏好和固定“全部平台”/滑条/拖动不能被主题配置污染。

### Task 1: 配置、筛选与平台能力
Files: shared/topic.ts；test/topic.test.ts。
Interfaces: Topic、TopicSettings、topicSources、validateTopicSettings、filterTopicEntries、platformSearchLink、queryTerms、readTopics/writeTopics。
- [x] 先写验证/筛选/来源分组/旧数据兼容失败测试并运行。
- [x] 实现独立配置验证、来源清单与过滤/去重/时间未知分组；不改原layout。
- [x] 运行定向测试通过并提交。

### Task 2: 真实公开搜索与服务器
Files: server/search/adapters.ts、server/search/service.ts、migrations/0004_topic_search_limits.sql、server/api/topic-search.ts；test/topic-search.test.ts。独立SQL显式执行，不运行账号迁移链。
Interfaces: SearchRequest、SearchResult；parseBaiduSearch、parseBilibiliSearch；createSearchService(deps)，默认H3 GET处理器。
- [x] 匿名探测百度资讯/B站HTML，保存公共返回证据，选可复核的解析形态。
- [x] 先写页面验证、无效链接/日期、缓存键隔离、失败缓存、限流/缺配置测试，观察失败。
- [x] 固定上游、无Cookie、8s超时无自动重试；30min缓存/空结果5min；短期原子D1限流；仅当前实例合并请求。
- [x] 类型/定向测试；提交；独立预览实测后决定适配器可用状态。

### Task 3: 主题编辑与列表
Files: src/components/portal/topics.tsx、topic-feed.tsx、use-topics.ts、index.tsx、portal.css；test/topic-client.test.ts。
Interfaces: TopicSidebar、TopicDialog、TopicFeed、useTopics、runTopicJobs。
- [x] 先写队列并发/取消/旧结果隔离测试并运行失败。
- [x] 添加栏目类型选择，主题命名/编辑/删/本地持久化；移动端布局。
- [x] 所有平台分批查询与状态，主动搜索词批次、剩余词入口；已知/未知时间分栏。
- [x] 原资讯与主题互斥加载，离开主题恢复原栏目、平台筛选与拖动。
- [x] 定向测试与类型检查通过；提交。

### Task 4: 审查、云端与交付
Files: scripts/release/local.mjs测试清单；docs/topic-search.md；项目外evidence/topic-search-delivery.json。
- [x] 独立整体验证审查；修复实际问题，追加针对测试，必要回归/构建通过。
- [x] 使用现有独立预览；显式幂等创建专用限流表/加密Secret，不执行账号迁移。
- [x] 实测至少一条自动搜索热榜外结果；真实鼠标创建/编辑/保存/删除/刷新/390px和旧功能回归。
- [x] GitHub独立版本备份；正式发布；正式API/界面复核；恢复测试偏好和模拟状态。
- [x] 推backup功能分支、检查干净/锁释放，完成证据和用户说明。

## 执行记录
完成：2026-10-21。正式7657521/e48a3305，385测试通过；证据在项目外evidence/topic-search-delivery.json。用户已要求“先把能做的做了”，无需再请求实施/发布许可。不能以测试上游替身代替云端公开搜索验收。
