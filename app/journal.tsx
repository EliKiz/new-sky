"use client";

import { useOptimistic, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { publish } from "./actions";
import type { Post } from "./feed";
import { Icon } from "./icons";

const places: Record<string, string> = {
  ridge: "Dolomites, Italy", lake: "Lake Braies, Italy",
  city: "Tokyo, Japan", trail: "Julian Alps, Slovenia",
};
const choices = [
  ["mina", "profile", "Mina Park"], ["hiking", "mountain", "Hiking"], ["photo", "camera", "Photography"],
] as const;
type Selection = Record<typeof choices[number][0], boolean>;

function Composer() {
  const modal = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    try {
      if (!await publish(new FormData(form))) {
        setError("Enter a title and select at least one category.");
        return;
      }
      modal.current?.close();
      form.reset();
      router.replace("/");
    } catch {
      setError("Could not publish. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className="primary" onClick={() => { setError(""); modal.current?.showModal(); }}>
      <Icon name="plus" />New post
    </button>
    <dialog className="glass composer" ref={modal} aria-labelledby="new-title">
      <form onSubmit={submit}>
        <div className="row"><h2 id="new-title">New post</h2>
          <button type="button" className="icon" aria-label="Close" onClick={() => modal.current?.close()}><Icon name="close" /></button>
        </div>
        <label>Title<input name="title" required maxLength={60} placeholder="A day in the mountains" /></label>
        <fieldset><legend>Cover</legend>
          <div className="covers">{Object.entries(places).map(([key, place]) =>
            <label key={key}><input type="radio" name="cover" value={key} defaultChecked={key === "ridge"} aria-label={place} />
              <span className={"scene " + key} /></label>
          )}</div>
        </fieldset>
        <fieldset><legend>Categories</legend>
          <label><input type="checkbox" name="10" defaultChecked /> Hiking</label>
          <label><input type="checkbox" name="20" defaultChecked /> Photography</label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button className="primary wide" disabled={busy}>{busy ? "Publishing…" : "Publish as Mina Park"}</button>
      </form>
    </dialog>
  </>;
}

function Photograph({ post }: { post: Post }) {
  const lightbox = useRef<HTMLDialogElement>(null);
  const mina = post.author_id === 7;
  return <article className="photograph">
    <div className={"scene " + post.media_key} />
    <div className="photo-top row">
      <div className="byline">
        <span className={mina ? "avatar" : "avatar second"}>{mina ? "MP" : "AC"}</span>
        <div>{mina ? <a href="/profiles/7">Mina Park</a> : "Alex Cole"}<small>Post #{post.post_id}</small></div>
      </div>
      <button className="icon frost" aria-label={"Expand " + post.title} onClick={() => lightbox.current?.showModal()}>
        <Icon name="expand" />
      </button>
    </div>
    <div className="caption">
      <div className="location"><Icon name="pin" />{places[post.media_key]}</div>
      <h2>{post.title}</h2>
      <div className="tags">
        {post.hiking && <span>Hiking</span>}{post.photo && <span>Photography</span>}
        {!post.hiking && !post.photo && <span>City life</span>}
      </div>
    </div>
    <dialog ref={lightbox} className="lightbox" aria-label={post.title}>
      <div className={"scene " + post.media_key} />
      <button className="icon frost" aria-label="Close photo" onClick={() => lightbox.current?.close()}><Icon name="close" /></button>
    </dialog>
  </article>;
}

export default function Journal({ posts, selected }: { posts: Post[]; selected: Selection }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [switches, setSwitches] = useOptimistic(selected);
  const count = (post: Post) => Number(selected.mina && post.author_id === 7) +
    Number(selected.hiking && post.hiking) + Number(selected.photo && post.photo);
  const paths = posts.reduce((sum, post) => sum + count(post), 0);
  const first = posts[0];
  function filter(name: keyof Selection) {
    const next = { ...selected, [name]: !selected[name] };
    const params = new URLSearchParams({ apply: "1" });
    for (const [key] of choices) if (next[key]) params.set(key, "on");
    start(() => {
      setSwitches(next);
      router.replace("/?" + params, { scroll: false });
    });
  }
  return <>
    <div className="heading row">
      <h1>My feed</h1><Composer />
    </div>
    <div className="columns">
      <aside className="sidebar">
        <section className="panel glass">
          <div className="row"><h2>Subscriptions</h2>
            <a className="text-link" href="/">Reset</a>
          </div>
          <form method="get">
            <input type="hidden" name="apply" value="1" />
            {choices.map(([key, icon, label]) => <label className="setting" key={key}>
              <span className={"tile " + key}><Icon name={icon} /></span>{label}
              <input type="checkbox" name={key} checked={switches[key]} disabled={pending} onChange={() => filter(key)} />
            </label>)}
            <noscript><button className="primary">Apply filters</button></noscript>
          </form>
        </section>
        <section className="panel glass results" aria-live="polite">
          <h2><Icon name="database" />Feed query</h2>
          <dl>
            <div><dt>Matches</dt><dd>{paths}</dd></div>
            <div><dt>Duplicates</dt><dd>{paths - posts.length}</dd></div>
            <div><dt>Posts</dt><dd>{posts.length}</dd></div>
          </dl>
          <p>{first ? `Post #${first.post_id} matches ${count(first)} subscription${count(first) === 1 ? "" : "s"} and appears once.` : "Switch on a subscription to see matching posts."}</p>
          <a className="text-link" href="https://github.com/EliKiz/new-sky/blob/master/examples/feed.sql" target="_blank" rel="noreferrer">View SQL <Icon name="arrow" /></a>
        </section>
      </aside>
      <section className="stream" aria-label="Posts" aria-busy={pending}>
        {posts.map(post => <Photograph post={post} key={post.post_id} />)}
        {!posts.length && <div className="glass panel empty">
          <h2>No matching posts</h2><p>Choose an author or category to rebuild your feed.</p><a className="primary" href="/">Restore subscriptions</a>
        </div>}
        {first?.has_more && <p>Showing the 20 most recent posts.</p>}
      </section>
    </div>
  </>;
}
