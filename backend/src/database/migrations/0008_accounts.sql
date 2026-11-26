-- Account settings: sign-in with Google, how each session was started, when the password last changed.

ALTER TABLE users
  ADD COLUMN google_sub          text UNIQUE,      -- Google's stable account id ("sub"), set when the staff member connects Google
  ADD COLUMN google_email        citext,           -- shown in account settings; never used to sign in
  ADD COLUMN google_linked_at    timestamptz,
  ADD COLUMN password_changed_at timestamptz;

ALTER TABLE sessions
  ADD COLUMN method text NOT NULL DEFAULT 'password' CHECK (method IN ('password', 'google'));

-- A sign-in with Google in progress: created when the browser is sent to Google, used once when it comes
-- back, and only valid for 10 minutes. Ties the answer to the browser that asked (state, PKCE, nonce).
CREATE TABLE oauth_states (
  state         text PRIMARY KEY,
  mode          text NOT NULL CHECK (mode IN ('login', 'link')),
  user_id       uuid REFERENCES users(id) ON DELETE CASCADE,  -- the signed-in staff member when connecting
  nonce         text NOT NULL,
  code_verifier text NOT NULL,
  next_path     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_states_created_idx ON oauth_states (created_at);
