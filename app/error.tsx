"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section className="panel glass empty">
    <h2>Unable to open this page</h2>
    <p>Check that both Next.js and FastAPI are running, then try again.</p>
    <button className="primary" onClick={reset}>Try again</button>
  </section>;
}
