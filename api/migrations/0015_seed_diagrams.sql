INSERT INTO diagrams (place_id, name, created_at, updated_at) SELECT id, '全体', created_at, updated_at FROM places WHERE NOT EXISTS (SELECT 1 FROM diagrams d WHERE d.place_id = places.id)
