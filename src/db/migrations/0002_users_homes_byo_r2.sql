-- Migration 0002: Lightweight user accounts, N:M shared Homes (home_members),
-- invite codes, per-Home BYO-R2 encrypted storage, memory authors, and per-user Web Push

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_instance_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Frames: invite_code (for inviting members) + r2_config_enc (encrypted BYO-R2 credentials)
ALTER TABLE frames
  ADD COLUMN IF NOT EXISTS invite_code TEXT;

ALTER TABLE frames
  ADD COLUMN IF NOT EXISTS r2_config_enc TEXT;

UPDATE frames
SET invite_code = 'JOIN-' || UPPER(SUBSTR(MD5(id::text || '-' || clock_timestamp()::text), 1, 8))
WHERE invite_code IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'frames_invite_code_key') THEN
    ALTER TABLE frames ADD CONSTRAINT frames_invite_code_key UNIQUE (invite_code);
  END IF;
END $$;

-- Home members (N:M between users and frames/homes)
CREATE TABLE IF NOT EXISTS home_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  frame_id UUID NOT NULL REFERENCES frames(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_home_members_frame_user
  ON home_members (frame_id, user_id);

CREATE INDEX IF NOT EXISTS idx_home_members_user
  ON home_members (user_id);

-- Memories: real author attribution
ALTER TABLE memories
  ADD COLUMN IF NOT EXISTS author_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE memories
  ADD COLUMN IF NOT EXISTS author_name TEXT;

-- Push subscriptions: associate with user_id
ALTER TABLE push_subscriptions
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE CASCADE;
