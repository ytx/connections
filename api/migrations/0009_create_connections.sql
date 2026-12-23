CREATE TABLE connections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  place_id BIGINT UNSIGNED NOT NULL,
  a_item_id BIGINT UNSIGNED NOT NULL,
  a_port_id BIGINT UNSIGNED NOT NULL,
  b_item_id BIGINT UNSIGNED NOT NULL,
  b_port_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_connections_a (a_item_id, a_port_id),
  UNIQUE KEY uq_connections_b (b_item_id, b_port_id),
  KEY ix_connections_place (place_id),
  CONSTRAINT fk_connections_place FOREIGN KEY (place_id) REFERENCES places (id) ON DELETE CASCADE,
  CONSTRAINT fk_connections_a_item FOREIGN KEY (a_item_id) REFERENCES items (id) ON DELETE CASCADE,
  CONSTRAINT fk_connections_a_port FOREIGN KEY (a_port_id) REFERENCES definition_ports (id) ON DELETE CASCADE,
  CONSTRAINT fk_connections_b_item FOREIGN KEY (b_item_id) REFERENCES items (id) ON DELETE CASCADE,
  CONSTRAINT fk_connections_b_port FOREIGN KEY (b_port_id) REFERENCES definition_ports (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
