import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import FollowButton from "../../../examples/FollowButton";

export default async function Profile() {
  const session = (await cookies()).get("session")?.value;
  if (!session) redirect("/demo-session");
  const response = await fetch("http://127.0.0.1:3010/demo-profile", {
    headers: { Cookie: "session=" + encodeURIComponent(session) },
    cache: "no-store",
  });
  if (response.status === 401) redirect("/demo-session");
  if (!response.ok) throw new Error("Could not load the demo profile");
  const { csrf, following } = await response.json();

  return (
    <>
      <small>Next.js · FastAPI</small>
      <h1>Follow an author</h1>
      <p>Try this profile with JavaScript disabled, then enable it and reload.
        The same form works in both cases.</p>
      <article className="profile">
        <div><small>Trail photographer</small><h2>Mina Park</h2></div>
        <FollowButton authorId={7} csrf={csrf} following={following} />
      </article>
      <p>Without JavaScript, FastAPI redirects back to this profile.
        Once React is ready the button updates in place.</p>
      <form action="/reset-follow" method="post">
        <input type="hidden" name="csrf" value={csrf} />
        <button className="secondary">Reset follow</button>
      </form>
    </>
  );
}
