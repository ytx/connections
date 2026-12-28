CREATE TABLE review_calls (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  called_at DATETIME NOT NULL,
  result VARCHAR(20) NOT NULL,
  input_tokens INT NULL,
  output_tokens INT NULL,
  KEY ix_review_calls_called_at (called_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
