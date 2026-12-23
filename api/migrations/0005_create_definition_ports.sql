CREATE TABLE definition_ports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  definition_id BIGINT UNSIGNED NOT NULL,
  port_key CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  label VARCHAR(60) NOT NULL,
  shape VARCHAR(32) NOT NULL,
  gender VARCHAR(8) NOT NULL,
  standard VARCHAR(60) NOT NULL,
  position INT UNSIGNED NOT NULL,
  UNIQUE KEY uq_definition_ports_key (definition_id, port_key),
  CONSTRAINT fk_definition_ports_definition FOREIGN KEY (definition_id) REFERENCES definitions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
