import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

async function openFeed() {
  const db = new PGlite();
  await db.exec(await readFile("examples/feed.sql", "utf8"));
  await db.exec(`
    INSERT INTO users VALUES (1), (7), (8);
    INSERT INTO categories VALUES (10), (20);
    INSERT INTO posts VALUES
      (42, 7, 'First light on the ridge', 'published', '2026-01-03 07:00Z'),
      (41, 8, 'Blue hour by the lake',    'published', '2026-01-03 07:00Z'),
      (40, 7, 'City after rain',          'published', '2026-01-02 18:00Z'),
      (39, 8, 'Notes from the trail',     'published', '2026-01-01 09:00Z'),
      (43, 7, 'Private draft',            'hidden',    '2026-01-04 12:00Z');
    INSERT INTO post_categories
    SELECT post_id, category_id, published_at
      FROM (VALUES (42,10), (42,20), (41,20), (39,10), (43,10)) t(post_id,category_id)
      JOIN posts ON id = post_id;
  `);
  return db;
}

let database: Promise<PGlite> | undefined;

export async function readFeed(author: boolean, hiking: boolean, photography: boolean) {
  const db = await (database ??= openFeed());
  // A single PGlite session owns the temporary tables. Isolate each preview
  // in a transaction so concurrent readers cannot change each other's filters.
  return db.transaction(async tx => {
    await tx.exec("DELETE FROM author_follows; DELETE FROM category_follows;");
    if (author) await tx.exec("INSERT INTO author_follows VALUES (1, 7)");
    if (hiking) await tx.exec("INSERT INTO category_follows VALUES (1, 10)");
    if (photography) await tx.exec("INSERT INTO category_follows VALUES (1, 20)");
    const { rows } = await tx.query<{ post_id: number; media_key: string }>(
      "SELECT post_id, media_key FROM pg_temp.feed(1) ORDER BY published_at DESC, post_id DESC"
    );
    return rows;
  });
}
