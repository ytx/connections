CREATE TABLE diagram_lines (
  diagram_id BIGINT UNSIGNED NOT NULL,
  connection_id BIGINT UNSIGNED NOT NULL,
  dx INT NOT NULL,
  PRIMARY KEY (diagram_id, connection_id),
  KEY ix_diagram_lines_connection (connection_id),
  CONSTRAINT fk_diagram_lines_diagram FOREIGN KEY (diagram_id) REFERENCES diagrams (id) ON DELETE CASCADE,
  CONSTRAINT fk_diagram_lines_connection FOREIGN KEY (connection_id) REFERENCES connections (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
