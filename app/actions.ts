"use server";

import { revalidatePath } from "next/cache";
import { insertPost } from "./feed";

export async function publish(form: FormData) {
  const title = String(form.get("title") ?? "").trim();
  const cover = String(form.get("cover"));
  const categories = [10, 20].filter(id => form.has(String(id)));
  if (!title || title.length > 60 || !["ridge", "lake", "city", "trail"].includes(cover)
      || !categories.length) return false;
  await insertPost(title, cover, categories);
  revalidatePath("/");
  return true;
}
