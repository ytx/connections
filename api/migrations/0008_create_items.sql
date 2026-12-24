CREATE TABLE items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  place_id BIGINT UNSIGNED NOT NULL,
  definition_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NULL,
  diagram_x INT NOT NULL,
  diagram_y INT NOT NULL,
  cable_length_cm DECIMAL(5,1) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  KEY ix_items_place (place_id),
  KEY ix_items_definition (definition_id),
  CONSTRAINT fk_items_place FOREIGN KEY (place_id) REFERENCES places (id) ON DELETE CASCADE,
  CONSTRAINT fk_items_definition FOREIGN KEY (definition_id) REFERENCES definitions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
