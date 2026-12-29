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

-- A finished shop is a snapshot: its names and numbers are copied, not looked up.
-- `got` and `needed` hold [{itemId, name, quantity, bought}].
CREATE TABLE IF NOT EXISTS shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  -- Not a reference: the shop stays when the shopper leaves.
  user_id uuid NOT NULL,
  by_name text NOT NULL,
  store text NOT NULL,
  bought_on date NOT NULL,
  got jsonb NOT NULL,
  needed jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- A request sent twice counts once. The same id in another household is another request.
CREATE UNIQUE INDEX IF NOT EXISTS shops_request ON shops (household_id, request_id);
CREATE INDEX IF NOT EXISTS shops_newest ON shops (household_id, created_at);

CREATE TABLE IF NOT EXISTS purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  -- For all of `quantity` together.
  cents integer NOT NULL CHECK (cents >= 0)
);
CREATE INDEX IF NOT EXISTS purchases_item ON purchases (item_id);
CREATE INDEX IF NOT EXISTS purchases_shop ON purchases (shop_id);

-- How a person matched a receipt line by hand. Without an item, a match that was taken off:
-- the text is not matched by itself.
CREATE TABLE IF NOT EXISTS receipt_names (
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  text text NOT NULL,
  item_id uuid REFERENCES items (id) ON DELETE CASCADE,
  PRIMARY KEY (household_id, text)
);
ALTER TABLE receipt_names ALTER COLUMN item_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS receipt_names_item ON receipt_names (item_id);

-- Each person has seen every shop up to this time.
CREATE TABLE IF NOT EXISTS shop_seen (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  seen_until timestamptz NOT NULL,
  PRIMARY KEY (user_id, household_id)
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

-- `ingredients` holds [{name, amount}], `steps` a list of sentences. A removed recipe stays as an
-- empty row, so that the request that made it, sent again, does not make it anew.
CREATE TABLE IF NOT EXISTS recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  name text NOT NULL,
  ingredients jsonb NOT NULL,
  steps jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  removed boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS recipes_request ON recipes (household_id, request_id);

CREATE TABLE IF NOT EXISTS recipe_photos (
  recipe_id uuid PRIMARY KEY REFERENCES recipes (id) ON DELETE CASCADE,
  content_type text NOT NULL,
  bytes bytea NOT NULL,
  version integer NOT NULL DEFAULT 1
);
