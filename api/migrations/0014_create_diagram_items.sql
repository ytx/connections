CREATE TABLE diagram_items (
  diagram_id BIGINT UNSIGNED NOT NULL,
  item_id BIGINT UNSIGNED NOT NULL,
  x INT NOT NULL,
  y INT NOT NULL,
  PRIMARY KEY (diagram_id, item_id),
  KEY ix_diagram_items_item (item_id),
  CONSTRAINT fk_diagram_items_diagram FOREIGN KEY (diagram_id) REFERENCES diagrams (id) ON DELETE CASCADE,
  CONSTRAINT fk_diagram_items_item FOREIGN KEY (item_id) REFERENCES items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
