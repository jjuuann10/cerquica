-- Migration 0001: Multi-frame support, memory size tracking, and remote reload nonce

CREATE TABLE IF NOT EXISTS frames (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL DEFAULT 'Familia',
  pair_code TEXT NOT NULL UNIQUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO frames (id, name, pair_code, is_default)
VALUES ('00000000-0000-4000-8000-000000000001', 'Casa', 'default', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Memories: add frame_id + size_bytes
ALTER TABLE memories
  ADD COLUMN IF NOT EXISTS frame_id UUID DEFAULT '00000000-0000-4000-8000-000000000001';

UPDATE memories
SET frame_id = '00000000-0000-4000-8000-000000000001'
WHERE frame_id IS NULL;

ALTER TABLE memories
  ALTER COLUMN frame_id SET NOT NULL,
  ALTER COLUMN frame_id SET DEFAULT '00000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'memories_frame_id_fkey') THEN
    ALTER TABLE memories
      ADD CONSTRAINT memories_frame_id_fkey
      FOREIGN KEY (frame_id) REFERENCES frames(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE memories
  ADD COLUMN IF NOT EXISTS size_bytes INTEGER;

CREATE INDEX IF NOT EXISTS idx_memories_frame_created
  ON memories (frame_id, created_at DESC);

-- Reactions: add frame_id
ALTER TABLE reactions
  ADD COLUMN IF NOT EXISTS frame_id UUID DEFAULT '00000000-0000-4000-8000-000000000001';

UPDATE reactions
SET frame_id = '00000000-0000-4000-8000-000000000001'
WHERE frame_id IS NULL;

ALTER TABLE reactions
  ALTER COLUMN frame_id SET NOT NULL,
  ALTER COLUMN frame_id SET DEFAULT '00000000-0000-4000-8000-000000000001';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reactions_frame_id_fkey') THEN
    ALTER TABLE reactions
      ADD CONSTRAINT reactions_frame_id_fkey
      FOREIGN KEY (frame_id) REFERENCES frames(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_reactions_frame_created
  ON reactions (frame_id, created_at DESC);

-- Frame settings: migrate singleton id=1 to frame_id UUID PK and add reload_nonce
ALTER TABLE frame_settings
  ADD COLUMN IF NOT EXISTS frame_id UUID DEFAULT '00000000-0000-4000-8000-000000000001';

ALTER TABLE frame_settings
  ADD COLUMN IF NOT EXISTS reload_nonce INTEGER NOT NULL DEFAULT 0;

UPDATE frame_settings
SET frame_id = '00000000-0000-4000-8000-000000000001'
WHERE frame_id IS NULL;

ALTER TABLE frame_settings
  ALTER COLUMN frame_id SET NOT NULL,
  ALTER COLUMN frame_id SET DEFAULT '00000000-0000-4000-8000-000000000001';

ALTER TABLE frame_settings
  DROP CONSTRAINT IF EXISTS frame_settings_singleton;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'frame_settings' AND column_name = 'id'
  ) THEN
    ALTER TABLE frame_settings DROP CONSTRAINT IF EXISTS frame_settings_pkey;
    ALTER TABLE frame_settings DROP COLUMN id;
    ALTER TABLE frame_settings ADD PRIMARY KEY (frame_id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'frame_settings_frame_id_fkey') THEN
    ALTER TABLE frame_settings
      ADD CONSTRAINT frame_settings_frame_id_fkey
      FOREIGN KEY (frame_id) REFERENCES frames(id) ON DELETE CASCADE;
  END IF;
END $$;

INSERT INTO frame_settings (frame_id)
VALUES ('00000000-0000-4000-8000-000000000001')
ON CONFLICT (frame_id) DO NOTHING;
