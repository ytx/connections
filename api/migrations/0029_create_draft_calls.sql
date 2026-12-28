CREATE TABLE draft_calls (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  called_at DATETIME NOT NULL,
  result VARCHAR(20) NOT NULL,
  input_tokens INT NULL,
  output_tokens INT NULL,
  KEY ix_draft_calls_called_at (called_at),
  KEY ix_draft_calls_user_called_at (user_id, called_at),
  CONSTRAINT fk_draft_calls_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
