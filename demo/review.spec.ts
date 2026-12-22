import { expect, test, type Page } from "@playwright/test";

test("the browser tab uses the New Sky favicon", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('link[rel="icon"][href^="/favicon.ico"]').first()).toBeAttached();
  const icon = await page.request.get("/favicon.ico");
  expect(icon.status()).toBe(200);
  expect(icon.headers()["content-type"]).toMatch(/^image\//);
  expect((await icon.body()).subarray(0, 4)).toEqual(Buffer.from([0, 0, 1, 0]));
});

test("the rendered feed follows the SQL selection and hides drafts", async ({ page }) => {
  await page.goto("/");
  const posts = page.locator("article small");
  await expect(posts).toHaveText(["Post #42", "Post #41", "Post #40", "Post #39"]);
  await page.waitForLoadState("networkidle");
  await page.getByRole("complementary").getByLabel("Mina Park").uncheck();
  await expect(posts).toHaveText(["Post #42", "Post #41", "Post #39"]);
  await page.getByRole("complementary").getByLabel("Hiking").uncheck();
  await expect(posts).toHaveText(["Post #42", "Post #41"]);
  await page.getByRole("complementary").getByLabel("Photography").uncheck();
  await expect(page.getByText(/No matching posts/)).toBeVisible();
});

test("timeouts reach FastAPI and a healthy retry restores the thread", async ({ page }) => {
  await page.goto("/timeouts");
  await page.getByRole("button", { name: "Load post" }).click();
  await expect(page.getByText(/post loaded without comments/)).toBeVisible();
  await page.getByRole("button", { name: "Restore service and retry" }).click();
  await expect(page.getByText(/both available/)).toBeVisible();
  await page.getByRole("radio", { name: /Post delayed/ }).check();
  await page.getByRole("button", { name: "Load post" }).click();
  await expect(page.getByText(/503/)).toBeVisible();
});

for (const [width, height] of [[1440, 960], [390, 844]]) {
  test(`all four pages fit a ${width}px viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [path, heading] of [
      ["/", "My feed"], ["/cache", "Guest cache"], ["/timeouts", "Request timeouts"], ["/profiles/7", "Author profile"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(4);
      expect(await page.locator("html").evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(width);
      if (path === "/") {
        await expect(page.getByRole("article").first()).toBeInViewport();
        expect((await page.request.get("/journal.webp")).ok()).toBe(true);
        await page.screenshot({ path: `test-results/screens/feed-${width}.png` });
        await page.getByRole("button", { name: "Expand First light on the ridge" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
      if (path === "/cache") {
        await expect(page.getByText("Recorded in CI")).toBeVisible();
        for (const name of ["Cold cache", "After expiry", "Load comments"]) {
          await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
        }
        await expect(page.getByText("200 · STALE")).toHaveCount(2);
      }
    }
  });
}

const follow = (page: Page) => page.getByRole("button", { name: "Follow", exact: true });
const following = (page: Page) => page.getByRole("button", { name: "Following" });

async function resetProfile(page: Page) {
  await page.goto("/profiles/7");
  await page.getByRole("button", { name: "Reset follow" }).click();
  await expect(follow(page)).toBeEnabled();
}

test.describe("server-rendered profile", () => {
  test.use({ javaScriptEnabled: false });

  test("a native POST redirects and the server renders Following", async ({ page }) => {
    await resetProfile(page);
    await expect(page.getByText("Native form", { exact: true })).toBeVisible();
    const submitted = page.waitForResponse("**/authors/7/follow");
    await follow(page).click();
    const response = await submitted;
    expect(response.request().method()).toBe("POST");
    expect(response.status()).toBe(303);
    await expect(page).toHaveURL(/\/profiles\/7$/);
    await expect(following(page)).toBeDisabled();
  });
});

test("React handles a failed request, prevents another tap and persists a retry", async ({ page }) => {
  await resetProfile(page);
  await expect(page.getByText("React ready", { exact: true })).toBeVisible();
  const target = "**/authors/7/follow";
  const error = page.getByRole("article").getByRole("alert");
  await page.route(target, route => route.fulfill({ status: 503 }), { times: 1 });
  await follow(page).click();
  await expect(error).toContainText("Could not confirm");
  await expect(follow(page)).toBeEnabled();

  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(target, async route => {
    await hold;
    await route.continue();
  });
  const submitted = page.waitForResponse(target);
  await follow(page).click();
  try {
    await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();
  } finally {
    release();
  }
  const response = await submitted;
  expect(response.request().headers().accept).toBe("application/json");
  expect(response.status()).toBe(200);
  await expect(following(page)).toBeDisabled();
  await expect(error).toHaveCount(0);
  await page.reload();
  await expect(following(page)).toBeDisabled();
});

test("publishing stores a single post across both category matches", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New post" }).click();
  await page.getByLabel("Title").fill("A morning walk");
  await page.getByRole("button", { name: "Publish as Mina Park" }).click();
  const first = page.getByRole("article").first();
  await expect(first).toContainText("A morning walk");
  await page.reload();
  await expect(page.getByRole("heading", { name: "A morning walk" })).toHaveCount(1);
});
