CREATE TABLE IF NOT EXISTS amazon_rankings_snapshots (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  collected TEXT NOT NULL,
  best_count INTEGER NOT NULL,
  new_count INTEGER NOT NULL,
  issues INTEGER NOT NULL DEFAULT 0,
  best_name TEXT NOT NULL,
  new_name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS amazon_rankings_snapshots_day ON amazon_rankings_snapshots(day DESC, collected DESC);
CREATE TABLE IF NOT EXISTS amazon_rankings_parts (
  snapshot TEXT NOT NULL REFERENCES amazon_rankings_snapshots(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  part INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (snapshot, name, part)
) WITHOUT ROWID;
