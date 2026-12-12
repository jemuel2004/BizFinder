-- Sign-in security: blocks after repeated failures, and sign-in codes sent by email.

-- --- Failed sign-ins ---------------------------------------------------------------
-- Counted per email address typed on the sign-in page, whether or not it has an account, so nobody can
-- find out which addresses do. Only a hash of the address is kept: people sometimes type something else
-- in that field by mistake.
CREATE TABLE login_failures (
  email_hash     text        PRIMARY KEY,
  failures       integer     NOT NULL DEFAULT 0,
  blocks         integer     NOT NULL DEFAULT 0,
  blocked_until  timestamptz,
  last_failed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT login_failures_counts_check CHECK (failures >= 0 AND blocks >= 0)
);
COMMENT ON TABLE  login_failures IS 'Failed sign-ins per email address (SHA-256 hash). Too many in a row block that address for 5, then 10, then 15 minutes.';
COMMENT ON COLUMN login_failures.failures IS 'Attempts that failed (or are being checked) since the last sign-in or block.';
COMMENT ON COLUMN login_failures.blocks IS 'Blocks since the last sign-in: each one lasts longer, up to 15 minutes.';
CREATE INDEX login_failures_last_failed_idx ON login_failures (last_failed_at);

-- login_attempts now only counts failed sign-ins per connection (IP address): typed email addresses are
-- no longer kept in plain text. (The column stays, empty, so the version still running during a deploy
-- keeps working until the new one takes over.)
ALTER TABLE login_attempts ALTER COLUMN email DROP NOT NULL;
DELETE FROM login_attempts;
COMMENT ON COLUMN login_attempts.email IS 'No longer used (always empty): failures per address are counted in login_failures, as a hash.';
CREATE INDEX login_attempts_ip_idx ON login_attempts (ip, created_at) WHERE success = false;

-- --- Codes sent by email -------------------------------------------------------------
-- A sign-in (after the right password) or a new sign-in email that waits for the six-digit code sent by
-- email. The id is the SHA-256 hash of a random token that exists only in the person's cookie, and the
-- code's hash covers that token too: neither this table nor a code alone is enough to sign in.
CREATE TABLE email_codes (
  id         text        PRIMARY KEY,
  purpose    text        NOT NULL CHECK (purpose IN ('login', 'email')),
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      citext,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  code_hash  text,
  attempts   integer     NOT NULL DEFAULT 0,
  sends      integer     NOT NULL DEFAULT 0,
  sent_at    timestamptz,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- A code that was sent has an address, a hash and a time.
  CONSTRAINT email_codes_sent_check CHECK (num_nulls(code_hash, sent_at) IN (0, 2) AND (code_hash IS NULL OR email IS NOT NULL))
);
COMMENT ON TABLE  email_codes IS 'Sign-ins and new sign-in emails waiting for the code sent by email. Rows are deleted after an hour.';
COMMENT ON COLUMN email_codes.email IS 'Where the code goes; NULL while an account has no address that can receive one.';
COMMENT ON COLUMN email_codes.payload IS 'What to do once the code is right (for example: make this address the sign-in email).';
COMMENT ON COLUMN email_codes.used_at IS 'When the code was entered, or the sign-in was given up.';
CREATE INDEX email_codes_email_idx   ON email_codes (email, created_at);
CREATE INDEX email_codes_user_idx    ON email_codes (user_id) WHERE used_at IS NULL;
CREATE INDEX email_codes_created_idx ON email_codes (created_at);
