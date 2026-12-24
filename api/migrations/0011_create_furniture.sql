CREATE TABLE furniture (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  room_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(60) NOT NULL,
  x_cm INT NOT NULL,
  y_cm INT NOT NULL,
  width_cm INT NOT NULL,
  depth_cm INT NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  KEY ix_furniture_room (room_id),
  CONSTRAINT fk_furniture_room FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
