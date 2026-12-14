CREATE TABLE IF NOT EXISTS memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('photo', 'video', 'note')),
  caption TEXT,
  location TEXT,
  location_lat DOUBLE PRECISION,
  location_lon DOUBLE PRECISION,
  media_key TEXT,
  thumb_key TEXT,
  mime_type TEXT,
  width INTEGER,
  height INTEGER,
  duration_sec INTEGER,
  for_morning BOOLEAN NOT NULL DEFAULT FALSE,
  seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT media_key_required_for_media CHECK (
    (type = 'note' AND media_key IS NULL) OR
    (type IN ('photo', 'video') AND media_key IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_memories_created_at ON memories (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_unseen ON memories (created_at ASC) WHERE seen_at IS NULL;

CREATE TABLE IF NOT EXISTS reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_id UUID REFERENCES memories(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('miss_you', 'heart')),
  from_member TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reactions_created_at ON reactions (created_at DESC);

CREATE TABLE IF NOT EXISTS frame_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sender_name TEXT NOT NULL DEFAULT 'Tu persona',
  recipient_label TEXT NOT NULL DEFAULT 'casa',
  family_members JSONB NOT NULL DEFAULT '[]'::jsonb,
  setup_completed BOOLEAN NOT NULL DEFAULT FALSE,
  album_mode TEXT NOT NULL DEFAULT 'slideshow' CHECK (album_mode IN ('slideshow', 'pinned')),
  pinned_memory_id UUID REFERENCES memories(id) ON DELETE SET NULL,
  slideshow_interval_sec INTEGER NOT NULL DEFAULT 25 CHECK (slideshow_interval_sec BETWEEN 8 AND 600),
  return_date DATE,
  erasmus_city TEXT NOT NULL DEFAULT 'Erasmus',
  erasmus_lat DOUBLE PRECISION,
  erasmus_lon DOUBLE PRECISION,
  home_city TEXT,
  home_lat DOUBLE PRECISION,
  home_lon DOUBLE PRECISION,
  night_start TEXT NOT NULL DEFAULT '23:00',
  night_end TEXT NOT NULL DEFAULT '08:00',
  welcome_letter TEXT NOT NULL DEFAULT 'A partir de hoy, esta es vuestra ventana a mi viaje. Cada vez que miréis el marco, estaré un poco más cerquica.',
  welcome_opened_at TIMESTAMPTZ,
  last_seen_frame_at TIMESTAMPTZ,
  last_push_sent_at TIMESTAMPTZ,
  sync_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO frame_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
