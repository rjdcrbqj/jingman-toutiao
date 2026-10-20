-- 只新增账号数据；不得改动既有新闻 cache。
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  history_version INTEGER NOT NULL DEFAULT 0 CHECK(history_version >= 0)
);
CREATE TABLE IF NOT EXISTS account_identities (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('phone', 'wechat')),
  identifier TEXT NOT NULL,
  masked_phone TEXT,
  union_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, identifier)
);
CREATE INDEX IF NOT EXISTS idx_account_identities_account ON account_identities(account_id);
CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_account_sessions_account ON account_sessions(account_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_account_sessions_expiry ON account_sessions(expires_at);
CREATE TABLE IF NOT EXISTS account_preferences (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  focus TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(focus)),
  theme TEXT NOT NULL DEFAULT 'auto' CHECK(theme IN ('dark', 'light', 'auto')),
  column_id TEXT NOT NULL DEFAULT 'hottest',
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reading_history (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  request_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, url),
  UNIQUE(account_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_reading_history_account_time ON reading_history(account_id, viewed_at DESC, url);
CREATE TABLE IF NOT EXISTS login_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  phone_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('login', 'bind')),
  account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  browser_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts_left INTEGER NOT NULL DEFAULT 5 CHECK(attempts_left BETWEEN 0 AND 5),
  consumed_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK((purpose = 'login' AND account_id IS NULL) OR (purpose = 'bind' AND account_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_login_challenges_account ON login_challenges(account_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_login_challenges_phone ON login_challenges(phone_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_challenges_expiry ON login_challenges(expires_at);
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL CHECK(count >= 0),
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_expiry ON auth_rate_limits(expires_at);
CREATE TABLE IF NOT EXISTS wechat_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  browser_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('login', 'bind')),
  account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK((purpose = 'login' AND account_id IS NULL) OR (purpose = 'bind' AND account_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_wechat_states_account ON wechat_states(account_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_wechat_states_expiry ON wechat_states(expires_at);
-- 请求凭据仅保留 24 小时，与最多 200 条的阅读记录分开。
CREATE TABLE IF NOT EXISTS account_history_requests (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  accepted_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_account_history_requests_expiry ON account_history_requests(accepted_at);
