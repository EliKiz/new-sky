import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import FollowButton from "../../../examples/FollowButton";
import { Icon } from "../../icons";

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

  return <>
    <div className="heading row">
      <h1>Author profile</h1>
      <form action="/reset-follow" method="post">
        <input type="hidden" name="csrf" value={csrf} />
        <button className="secondary"><Icon name="reset" />Reset follow</button>
      </form>
    </div>
    <div className="columns">
      <article className="glass profile">
        <div className="scene ridge" />
        <div className="panel row">
          <div><span className="avatar">MP</span><h2>Mina Park</h2><p>Trail photographer</p></div>
          <FollowButton authorId={7} csrf={csrf} following={following} />
        </div>
      </article>
      <aside className="panel glass">
        <h2><Icon name="profile" />One form, two paths</h2>
        <p>Press Follow. Once React is ready, the button updates in place. Reload to check the saved state.</p>
        <p>Reset the follow, disable JavaScript and reload. The native form still works. FastAPI redirects back with a 303.</p>
        <p>This demo profile has its own session. The feed filters stay independent.</p>
      </aside>
    </div>
  </>;
}
