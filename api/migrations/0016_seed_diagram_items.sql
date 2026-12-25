INSERT INTO diagram_items (diagram_id, item_id, x, y) SELECT d.id, i.id, i.diagram_x, i.diagram_y FROM items i JOIN diagrams d ON d.place_id = i.place_id
