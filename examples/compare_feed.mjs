// Compare all pages with a full scan over generated fixture data.
// Only generated integers and fixed literals enter the fixture INSERTs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

let seed = 42;
const random = n => (seed = seed * 16807 % 2147483647) % n;
const ids = (n, start = 1) => Array.from({ length: n }, (_, i) => i + start);
const authors = ids(16, 201), categories = ids(8), readers = ids(200);
const sample = pool => pool.filter(() => random(4) === 0);
const posts = ids(110).map(id => ({
  id, author: authors[random(16)], time: random(12),
  hidden: random(7) === 0, categories: sample(categories),
}));
const follows = readers.map(id => ({ id, authors: sample(authors), categories: sample(categories) }));
const insert = (table, rows) =>
  `INSERT INTO ${table} VALUES ${rows.map(row => '(' + row.join(',') + ')').join(',')};`;

const db = new PGlite();
// Keep all six fractional digits across the JS boundary. Date loses microseconds.
async function page(reader, last) {
  const columns = 'SELECT post_id, published_at::text AS published_at, has_more';
  const result = last
    ? await db.query(columns + ' FROM pg_temp.feed($1, $2, $3)', [reader, last.published_at, last.post_id])
    : await db.query(columns + ' FROM pg_temp.feed($1)', [reader]);
  return result.rows;
}

try {
  await db.exec(readFileSync(new URL('./feed.sql', import.meta.url), 'utf8'));
  await db.exec([
    insert('users', [...readers, ...authors].map(id => [id])),
    insert('categories', categories.map(id => [id])),
    insert('posts', posts.map(p => [
      p.id, p.author, "'media'", p.hidden ? "'hidden'" : "'published'", `to_timestamp(${p.time})`
    ])),
    insert('post_categories', posts.flatMap(p =>
      p.categories.map(c => [p.id, c, `to_timestamp(${p.time})`]))),
    insert('author_follows', follows.flatMap(f => f.authors.map(a => [f.id, a]))),
    insert('category_follows', follows.flatMap(f => f.categories.map(c => [f.id, c]))),
    'ANALYZE posts; ANALYZE post_categories; ANALYZE author_follows; ANALYZE category_follows;',
  ].join('\n'));

  let pages = 0, total = 0;
  for (const user of follows) {
    const expected = posts
      .filter(p => !p.hidden && (user.authors.includes(p.author) ||
        p.categories.some(c => user.categories.includes(c))))
      .sort((a, b) => b.time - a.time || b.id - a.id)
      .map(p => p.id);
    const actual = [];
    let last;
    do {
      const rows = await page(user.id, last);
      assert.ok(rows.length <= 20);
      actual.push(...rows.map(row => row.post_id));
      last = rows.at(-1);
      assert.equal(last?.has_more ?? false, actual.length < expected.length);
      pages++;
    } while (last?.has_more);
    assert.deepEqual(actual, expected, 'Feed mismatch for reader ' + user.id);
    total += actual.length;
  }
  console.log(`Matched ${follows.length} readers, ${pages} pages, ${total} returned posts.`);

  await db.exec(`
    INSERT INTO users VALUES (301), (302);
    INSERT INTO author_follows VALUES (301, 302);
    INSERT INTO posts
      SELECT id, 302, 'photo', 'published', '2026-01-01 00:00:00.123456Z'
      FROM generate_series(1001, 1021) id;
  `);
  const first = await page(301);
  assert.equal(first.length, 20);
  assert.ok(first.at(-1).has_more);
  const second = await page(301, first.at(-1));
  assert.deepEqual([...first, ...second].map(row => row.post_id), ids(21, 1001).reverse());
  assert.equal(second[0].has_more, false);
  console.log('Microsecond cursor preserved all 21 tied posts across two pages.');
} finally {
  await db.close();
}
