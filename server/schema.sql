-- Applied on every start, so each statement must be safe to run again.

CREATE TABLE IF NOT EXISTS households (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  founder_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One household per person, so membership lives on the user.
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  household_id uuid REFERENCES households (id) ON DELETE SET NULL,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_household ON users (household_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sections_name ON sections (household_id, lower(name));

CREATE TABLE IF NOT EXISTS items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  section_id uuid REFERENCES sections (id) ON DELETE SET NULL,
  name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 0 AND 999),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_household ON items (household_id);

CREATE TABLE IF NOT EXISTS item_photos (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  content_type text NOT NULL,
  bytes bytea NOT NULL,
  version integer NOT NULL DEFAULT 1
);

-- What a household has added, by cleaned name, whether or not the item is still there.
CREATE TABLE IF NOT EXISTS additions (
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  section_id uuid REFERENCES sections (id) ON DELETE SET NULL,
  count integer NOT NULL,
  last_added timestamptz NOT NULL,
  PRIMARY KEY (household_id, key)
);

-- Items from before there was a history count once each. Only for a household with none,
-- so a later start counts nothing again. The long list is the spaces that \s leaves out.
INSERT INTO additions (household_id, key, name, section_id, count, last_added)
SELECT household_id, lower(tidy),
  (array_agg(tidy ORDER BY created_at DESC, id))[1],
  (array_agg(section_id ORDER BY created_at DESC, id))[1],
  count(*), max(created_at)
FROM (
  SELECT household_id, section_id, id, created_at,
    btrim(regexp_replace(name, '[\s\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g'), ' ') AS tidy
  FROM items
) i
WHERE NOT EXISTS (SELECT 1 FROM additions a WHERE a.household_id = i.household_id)
GROUP BY household_id, lower(tidy)
ON CONFLICT DO NOTHING;

-- Each answered "add these items" request, so that sending it again adds nothing.
CREATE TABLE IF NOT EXISTS batches (
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  item_ids text[] NOT NULL,
  PRIMARY KEY (household_id, request_id)
);
