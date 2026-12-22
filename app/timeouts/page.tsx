"use client";

import { useState } from "react";
import { Icon } from "../icons";

type Reply = { status: number; missing: boolean; elapsed: number };
const cases = [
  ["slow-thread", "Comments delayed", "3 s"],
  ["slow-post", "Post delayed", "3 s"],
  ["ok", "Healthy", "No delay"],
] as const;

export default function Timeouts() {
  const [mode, setMode] = useState("slow-thread");
  const [reply, setReply] = useState<Reply>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function request(scenario: string) {
    setMode(scenario);
    setBusy(true);
    setFailed(false);
    setReply(undefined);
    try {
      const start = performance.now();
      const response = await fetch("/probe?mode=" + scenario, { cache: "no-store", signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error("Probe failed");
      const data = await response.json();
      setReply({ ...data, elapsed: Math.round(performance.now() - start) });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="heading"><h1>Request timeouts</h1></div>
    <div className="columns">
      <section className="panel glass controls">
        <h2><Icon name="timer" />Upstream delay</h2>
        {cases.map(([key, label, time]) =>
          <label className="setting" key={key}>
            <input type="radio" name="delay" checked={mode === key} disabled={busy}
              onChange={() => { setMode(key); setReply(undefined); setFailed(false); }} />
            {label}<span>{time}</span>
          </label>
        )}
        <button className="primary wide" onClick={() => request(mode)} disabled={busy}>{busy ? "Loading…" : "Load post"}</button>
      </section>
      <div className="stack">
        <div className="panel glass" aria-live="polite">
          <div className="row"><h2>FastAPI response</h2><span className="chip">Post #42</span></div>
          {failed ? <p role="alert">FastAPI did not respond. Check the API on port 3010.</p> :
            !reply ? <p>{busy ? "Waiting for FastAPI…" : "Choose a delay and load the post to test the deadlines."}</p> :
            <>
              <div className={"response " + (reply.status === 200 ? "good" : "error")}>
                {reply.status} <span>{reply.elapsed} ms round trip</span>
              </div>
              {reply.status === 503 ? <p>The required post missed its deadline. Show a retry page.</p> :
                reply.missing ? <><p>The post loaded without comments. The optional request was cancelled.</p>
                  <button className="secondary" onClick={() => request("ok")}>Restore service and retry</button></> :
                  <p>The post and comments are both available.</p>}
            </>}
        </div>
        <div className="panel glass">
          <h2>Server deadlines</h2>
          <p>Both calls start together. FastAPI can return the post even if comments fail.</p>
          <div className="row"><b>Comments</b><span>200 ms</span></div>
          <div className="track"><i style={{ width: "57.14%" }} /></div>
          <div className="row"><b>Post and author</b><span>350 ms</span></div>
          <div className="track"><i /></div>
          <p>Upstream responses are fixtures. The round trip includes the browser and Next.js proxy.</p>
        </div>
      </div>
    </div>
  </>;
}
