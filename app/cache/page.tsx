import { Icon } from "../icons";

const run = "https://github.com/EliKiz/new-sky/actions/runs/50970507565/job/157354457523";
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
          <div className="row"><h2>50 guest requests</h2><span className="chip">Recorded in CI</span></div>
          <p>NGINX served the same post while comments took three seconds to load.</p>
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
          <h2>After the copy expired</h2>
          <p>Guests could still read the public post. Signed-in requests went to the origin.</p>
          <table>
            <thead><tr><th>Origin</th><th>Guest</th><th>Signed in</th></tr></thead>
            <tbody>{results.map(([code, guest, user]) =>
              <tr key={code}><th>{code}</th><td className="good">{guest}</td><td>{user}</td></tr>
            )}</tbody>
          </table>
        </div>
      </section>
      <aside className="panel glass">
        <h2><Icon name="cache" />Test setup</h2>
        <p>A real NGINX proxy forwarded misses to a FastAPI HTML renderer. The test counted renders at the origin.</p>
        <p>Five batches of ten requests hit a cold cache. Once the origin recovered, the full post replaced the stale copy.</p>
        <a className="text-link" target="_blank" rel="noreferrer" href="https://github.com/EliKiz/new-sky/blob/master/demo/test_proxy.py">Read the test <Icon name="arrow" /></a>
      </aside>
    </div>
  </>;
}
