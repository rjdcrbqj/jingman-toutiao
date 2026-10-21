-- 通过Wrangler迁移跟踪执行一次。旧代码忽略新字段，可兼容代码回滚。
ALTER TABLE account_preferences ADD COLUMN layout TEXT CHECK(layout IS NULL OR json_valid(layout));
