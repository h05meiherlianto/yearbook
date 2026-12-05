CREATE TABLE IF NOT EXISTS recaps (id TEXT PRIMARY KEY, owner_name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS moments (id SERIAL PRIMARY KEY, recap_id TEXT NOT NULL REFERENCES recaps(id) ON DELETE CASCADE, title TEXT NOT NULL, month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12), category TEXT NOT NULL CHECK (category IN ('Travel','Work','Family','Health','Fun','Learning')), note TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS idx_moments_recap ON moments(recap_id);
