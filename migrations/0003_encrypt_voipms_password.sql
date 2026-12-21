-- voipms_client_password now stores an AES-GCM envelope (v1.<iv>.<ciphertext>).
-- Plaintext values are not written by the Worker. Any legacy plaintext row is
-- re-encrypted on the next request when VOIPMS_CLIENT_PASSWORD_KEY is set.
-- The column itself is unchanged so existing databases keep the same schema.

CREATE INDEX IF NOT EXISTS idx_users_voipms_password
  ON users(id)
  WHERE voipms_client_password IS NOT NULL;
