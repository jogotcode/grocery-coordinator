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

-- How a person matched a receipt line by hand.
CREATE TABLE IF NOT EXISTS receipt_names (
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  text text NOT NULL,
  item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  PRIMARY KEY (household_id, text)
);
CREATE INDEX IF NOT EXISTS receipt_names_item ON receipt_names (item_id);

-- Each person has seen every shop up to this time.
CREATE TABLE IF NOT EXISTS shop_seen (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  household_id uuid NOT NULL REFERENCES households (id) ON DELETE CASCADE,
  seen_until timestamptz NOT NULL,
  PRIMARY KEY (user_id, household_id)
);
