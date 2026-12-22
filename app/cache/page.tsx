import { Icon } from "../icons";

const run = "https://github.com/EliKiz/new-sky/actions/runs/50975772406/job/157371776414";
const results = [
  ["500", "200 · STALE", "500 · BYPASS"],
  ["503", "200 · STALE", "503 · BYPASS"],
];

export default function Cache() {
  return <>
    <div className="heading row"><h1>Guest cache</h1>
      <a className="primary" href={run} target="_blank" rel="noreferrer">View run <Icon name="arrow" /></a>
    </div>
    <div className="columns">
      <section className="stack">
        <div className="panel glass">
          <div className="row"><h2>Cold cache</h2><span className="chip">Recorded in CI</span></div>
          <p>50 requests for the same post. When comments missed the 200 ms deadline, NGINX cached the post with a retry link.</p>
          <div className="chart" aria-hidden="true">
            {Array.from({ length: 50 }, (_, i) => <i key={i} />)}
          </div>
          <div className="key"><span>1 miss</span><span>49 hits</span></div>
          <dl>
            <div><dt>Renders</dt><dd>1</dd></div>
            <div><dt>Hit rate</dt><dd>98%</dd></div>
            <div><dt>Fresh for</dt><dd>5 s</dd></div>
          </dl>
        </div>
        <div className="panel glass">
          <h2>Origin errors after expiry</h2>
          <p>Guests could still read the public post. Signed-in requests went to the origin.</p>
          <table>
            <thead><tr><th>Origin</th><th>Guest</th><th>Signed in</th></tr></thead>
            <tbody>{results.map(([code, guest, user]) =>
              <tr key={code}><th>{code}</th><td className="good">{guest}</td><td>{user}</td></tr>
            )}</tbody>
          </table>
          <p>Withdrawing the post bypassed both cache entries, even during a later 503.</p>
        </div>
      </section>
      <aside className="panel glass">
        <h2><Icon name="cache" />After expiry</h2>
        <p>One request refreshed the post. The other 49 received the previous copy while the update ran. The next hit included comments.</p>
        <h2>Load comments</h2>
        <p>50 retries shared a separate five-second entry. FastAPI rendered once and NGINX served 49 hits.</p>
        <p>Each test used ten concurrent clients with different analytics cookies.</p>
        <a className="text-link" target="_blank" rel="noreferrer" href="https://github.com/EliKiz/new-sky/blob/master/demo/test_proxy.py">Read the test <Icon name="arrow" /></a>
      </aside>
    </div>
  </>;
}
