CREATE TABLE IF NOT EXISTS product_image_sequence (
    sequence_key TEXT PRIMARY KEY,
    last_number INTEGER NOT NULL CHECK (last_number > 0),
    updated_at TEXT NOT NULL
);
