-- Run after feed.sql, in the same session. Any mismatch aborts the check.
INSERT INTO users VALUES (1), (2), (3), (4);
INSERT INTO categories VALUES (10), (20);
INSERT INTO author_follows VALUES (1, 2), (4, 3);
INSERT INTO author_follows VALUES (1, 2) ON CONFLICT DO NOTHING;
INSERT INTO category_follows VALUES (1, 10), (1, 20);

-- One author, two categories, identical timestamps across a page boundary.
INSERT INTO posts
SELECT i, 2, 'photo/' || i, 'published', '2026-01-01 00:00:00.123456Z'
FROM generate_series(1, 42) i;
INSERT INTO posts VALUES (43, 2, 'hidden', 'hidden', '2026-01-02 00:00Z');
INSERT INTO post_categories
SELECT p.id, c.id, p.published_at FROM posts p CROSS JOIN categories c;
INSERT INTO posts VALUES (44, 3, 'other', 'published', '2026-01-02 00:00Z');

DO $$
BEGIN
    IF (SELECT array_agg(post_id) FROM pg_temp.feed(1))
        IS DISTINCT FROM ARRAY(SELECT generate_series(42, 23, -1)::bigint)
        OR NOT (SELECT has_more FROM pg_temp.feed(1) LIMIT 1)
    THEN RAISE EXCEPTION 'Wrong first page'; END IF;

    INSERT INTO posts VALUES (45, 2, 'new', 'published', '2026-01-03 00:00Z');
    IF (SELECT array_agg(post_id) FROM pg_temp.feed(1, '2026-01-01 00:00:00.123456Z', 23))
        IS DISTINCT FROM ARRAY(SELECT generate_series(22, 3, -1)::bigint)
    THEN RAISE EXCEPTION 'Page shifted after insert'; END IF;
    IF (SELECT array_agg(post_id) FROM pg_temp.feed(1, '2026-01-01 00:00:00.123456Z', 3))
        IS DISTINCT FROM ARRAY[2,1]::bigint[]
        OR (SELECT has_more FROM pg_temp.feed(1, '2026-01-01 00:00:00.123456Z', 3) LIMIT 1)
    THEN RAISE EXCEPTION 'Wrong final page'; END IF;

    DELETE FROM author_follows WHERE user_id = 1;
    IF (SELECT count(*) FROM pg_temp.feed(1) WHERE post_id = 42) <> 1
    THEN RAISE EXCEPTION 'Lost category match or returned duplicates'; END IF;
    DELETE FROM category_follows WHERE user_id = 1;
    IF EXISTS (SELECT FROM pg_temp.feed(1))
        OR (SELECT array_agg(post_id) FROM pg_temp.feed(4)) IS DISTINCT FROM ARRAY[44]::bigint[]
    THEN RAISE EXCEPTION 'Follow state crossed users'; END IF;
END $$;
SELECT 'Feed checks passed' AS result;
