-- Run in a fresh PostgreSQL session. All objects are temporary.
CREATE TEMP TABLE users (id bigint PRIMARY KEY);
CREATE TEMP TABLE categories (id bigint PRIMARY KEY);
CREATE TEMP TABLE author_follows (
    user_id bigint REFERENCES users, author_id bigint REFERENCES users,
    PRIMARY KEY (user_id, author_id)
);
CREATE TEMP TABLE category_follows (
    user_id bigint REFERENCES users, category_id bigint REFERENCES categories,
    PRIMARY KEY (user_id, category_id)
);
CREATE TEMP TABLE posts (
    id bigint PRIMARY KEY,
    author_id bigint NOT NULL REFERENCES users,
    media_key text NOT NULL,
    status text NOT NULL CHECK (status IN ('published', 'hidden')),
    published_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, published_at)
);
CREATE TEMP TABLE post_categories (
    post_id bigint,
    category_id bigint REFERENCES categories,
    published_at timestamptz NOT NULL,
    PRIMARY KEY (post_id, category_id),
    -- Prevent the category path from sorting a post at a different time.
    FOREIGN KEY (post_id, published_at) REFERENCES posts (id, published_at)
);
CREATE INDEX ON posts (author_id, published_at DESC, id DESC)
    WHERE status = 'published';
CREATE INDEX ON post_categories (category_id, published_at DESC, post_id DESC);

-- Pass both fields of the last returned row for the next page.
CREATE FUNCTION pg_temp.feed(
    reader bigint,
    before_time timestamptz DEFAULT 'infinity',
    before_id bigint DEFAULT 9223372036854775807
) RETURNS TABLE (post_id bigint, published_at timestamptz, media_key text, has_more boolean)
LANGUAGE sql STABLE AS $$
    WITH candidates AS (
        SELECT a.id, a.published_at
        FROM author_follows f
        CROSS JOIN LATERAL (
            SELECT p.id, p.published_at
            FROM posts p
            WHERE p.author_id = f.author_id AND p.status = 'published'
              AND (p.published_at, p.id) < (before_time, before_id)
            ORDER BY p.published_at DESC, p.id DESC LIMIT 21
        ) a
        WHERE f.user_id = reader
        UNION
        SELECT c.post_id, c.published_at
        FROM category_follows f
        CROSS JOIN LATERAL (
            SELECT pc.post_id, pc.published_at
            FROM post_categories pc JOIN posts p ON p.id = pc.post_id
            WHERE pc.category_id = f.category_id AND p.status = 'published'
              AND (pc.published_at, pc.post_id) < (before_time, before_id)
            ORDER BY pc.published_at DESC, pc.post_id DESC LIMIT 21
        ) c
        WHERE f.user_id = reader
    ), first_21 AS (
        SELECT * FROM candidates ORDER BY published_at DESC, id DESC LIMIT 21
    )
    SELECT f.id, f.published_at, p.media_key, count(*) OVER () > 20
    FROM first_21 f JOIN posts p ON p.id = f.id
    ORDER BY f.published_at DESC, f.id DESC LIMIT 20;
$$;
