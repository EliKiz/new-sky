import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

async function openFeed() {
  const db = new PGlite();
  await db.exec(await readFile("examples/feed.sql", "utf8"));
  await db.exec(`
    INSERT INTO users VALUES (1), (7), (8);
    INSERT INTO categories VALUES (10), (20);
    ALTER TABLE posts ADD COLUMN title text;
    INSERT INTO posts VALUES
      (42, 7, 'ridge', 'published', '2026-01-03 07:00Z', 'First light on the ridge'),
      (41, 8, 'lake', 'published', '2026-01-03 07:00Z', 'Blue hour by the lake'),
      (40, 7, 'city', 'published', '2026-01-02 18:00Z', 'City after rain'),
      (39, 8, 'trail', 'published', '2026-01-01 09:00Z', 'Notes from the trail'),
      (43, 7, 'ridge', 'hidden', '2026-01-04 12:00Z', 'Private draft');
    INSERT INTO post_categories
    SELECT post_id, category_id, published_at
      FROM (VALUES (42,10), (42,20), (41,20), (39,10), (43,10)) t(post_id,category_id)
      JOIN posts ON id = post_id;
  `);
  return db;
}

// One disposable PostgreSQL session per local Next.js process.
const local = globalThis as typeof globalThis & { newSkyDb?: Promise<PGlite> };
const database = () => local.newSkyDb ??= openFeed();

export type Post = {
  post_id: number; author_id: number; title: string; media_key: string;
  hiking: boolean; photo: boolean; has_more: boolean;
};

export async function readFeed(author: boolean, hiking: boolean, photography: boolean) {
  const db = await database();
  // Isolate the preview's subscription choices from concurrent requests.
  return db.transaction(async tx => {
    await tx.exec("DELETE FROM author_follows; DELETE FROM category_follows;");
    if (author) await tx.exec("INSERT INTO author_follows VALUES (1, 7)");
    if (hiking) await tx.exec("INSERT INTO category_follows VALUES (1, 10)");
    if (photography) await tx.exec("INSERT INTO category_follows VALUES (1, 20)");
    const { rows } = await tx.query<Post>(`
      SELECT f.post_id, f.media_key, f.has_more, p.title, p.author_id,
        EXISTS (SELECT FROM post_categories WHERE post_id=p.id AND category_id=10) AS hiking,
        EXISTS (SELECT FROM post_categories WHERE post_id=p.id AND category_id=20) AS photo
      FROM pg_temp.feed(1) f JOIN posts p ON p.id=f.post_id
      ORDER BY f.published_at DESC, f.post_id DESC`);
    return rows;
  });
}

export async function insertPost(title: string, cover: string, categories: number[]) {
  const db = await database();
  await db.transaction(async tx => {
    const { rows: [post] } = await tx.query<{ id: number }>(`
      INSERT INTO posts (id, author_id, media_key, status, title)
      SELECT max(id)+1, 7, $1, 'published', $2 FROM posts RETURNING id`, [cover, title]);
    for (const category of categories) {
      await tx.query("INSERT INTO post_categories SELECT id, $1, published_at FROM posts WHERE id=$2",
        [category, post.id]);
    }
  });
}
