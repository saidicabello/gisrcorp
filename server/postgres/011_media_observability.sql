ALTER TABLE generation_attempts
  ADD COLUMN media_bytes BIGINT CHECK (media_bytes > 0 AND media_bytes <= 52428800);
