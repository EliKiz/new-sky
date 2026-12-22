import { readFeed } from "./feed";

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Feed({ searchParams }: { searchParams: Params }) {
  const query = await searchParams;
  const enabled = (key: string) => !query.apply || query[key] === "on";
  const posts = await readFeed(enabled("mina"), enabled("hiking"), enabled("photo"));
  return (
    <>
      <small>PostgreSQL · PGlite</small>
      <h1>My feed</h1>
      <p>Post #42 matches Mina and both categories. Remove one match at a time and apply the filters.</p>
      <form method="get" className="filters">
        <input type="hidden" name="apply" value="1" />
        <label><input type="checkbox" name="mina" defaultChecked={enabled("mina")} /> Mina Park</label>
        <label><input type="checkbox" name="hiking" defaultChecked={enabled("hiking")} /> Hiking</label>
        <label><input type="checkbox" name="photo" defaultChecked={enabled("photo")} /> Photography</label>
        <button>Apply filters</button>
      </form>
      <section aria-label="Posts">
        {posts.map(post => (
          <article key={post.post_id}>
            <small>Post #{post.post_id}</small>
            <h2>{post.media_key}</h2>
          </article>
        ))}
        {!posts.length && <p>No matching posts. Select an author or category.</p>}
      </section>
      <p>Each request runs <code>examples/feed.sql</code> against sample subscriptions.
        The profile demo has its own follow state.</p>
    </>
  );
}
