CREATE TABLE account_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('create','restore_fail') NOT NULL,
  ip_hash BINARY(32) NOT NULL,
  created_at DATETIME NOT NULL,
  KEY ix_account_attempts_kind_ip_created (kind, ip_hash, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci