CREATE TABLE IF NOT EXISTS product_id_sequence (
    site_origin TEXT PRIMARY KEY,
    last_number INTEGER NOT NULL CHECK (last_number >= 0),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_id_reservations (
    site_origin TEXT NOT NULL,
    product_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (site_origin, product_id)
);

INSERT OR IGNORE INTO product_id_sequence (site_origin, last_number, updated_at)
SELECT
    site_origin,
    COALESCE(MAX(CASE
        WHEN product_id <> '' AND product_id NOT GLOB '*[^0-9]*'
        THEN CAST(product_id AS INTEGER)
    END), 0),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM products
GROUP BY site_origin;
