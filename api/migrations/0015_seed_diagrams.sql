INSERT INTO diagrams (place_id, name, created_at, updated_at) SELECT id, '全体', created_at, updated_at FROM places
