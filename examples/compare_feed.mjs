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
      const { rows } = last
        ? await db.query('SELECT * FROM pg_temp.feed($1, $2, $3)', [user.id, last.published_at, last.post_id])
        : await db.query('SELECT * FROM pg_temp.feed($1)', [user.id]);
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
} finally {
  await db.close();
}
