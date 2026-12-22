import { readFeed } from "./feed";
import Journal from "./journal";

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function Feed({ searchParams }: { searchParams: Params }) {
  const query = await searchParams;
  const enabled = (key: string) => !query.apply || query[key] === "on";
  const selected = { mina: enabled("mina"), hiking: enabled("hiking"), photo: enabled("photo") };
  const posts = await readFeed(selected.mina, selected.hiking, selected.photo);
  return <Journal posts={posts} selected={selected} />;
}
