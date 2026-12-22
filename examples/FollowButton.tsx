"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

type Props = { authorId: number; csrf: string; following: boolean };

// Only render on a private, signed-in profile. Key the component by author ID.
export default function FollowButton({ authorId, csrf, following }: Props) {
  const [state, setState] = useState<"idle" | "pending" | "done" | "error">("idle");
  const pending = useRef(false);
  const done = following || state === "done";
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || done) return;

    const form = event.currentTarget;
    pending.current = true;
    setState("pending");
    try {
      const response = await fetch(form.action, {
        method: "POST",
        body: new FormData(form),
        headers: { Accept: "application/json" },
        credentials: "same-origin",
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok || (await response.json()).following !== true) {
        throw new Error("Follow not confirmed");
      }
      setState("done");
    } catch {
      setState("error");
    } finally {
      pending.current = false;
    }
  }

  return (
    <form method="post" action={`/authors/${authorId}/follow`} onSubmit={submit}>
      <input type="hidden" name="csrf" value={csrf} />
      <small className="mode">{hydrated ? "React ready" : "Native form"}</small>
      <button type="submit" disabled={done || state === "pending"}>
        {done ? "Following" : state === "pending" ? "Saving…" : "Follow"}
      </button>
      {state === "error" && (
        <p role="alert">
          Could not confirm. <a href={`/profiles/${authorId}`}>Check your status</a> or try again.
        </p>
      )}
    </form>
  );
}
