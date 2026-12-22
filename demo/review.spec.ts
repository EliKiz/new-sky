import { expect, test, type Page } from "@playwright/test";

test("the rendered feed follows the SQL selection and hides drafts", async ({ page }) => {
  await page.goto("/");
  const posts = page.locator("article small");
  await expect(posts).toHaveText(["Post #42", "Post #41", "Post #40", "Post #39"]);
  await page.getByLabel("Mina Park").uncheck();
  await page.getByText("Apply filters").click();
  await expect(posts).toHaveText(["Post #42", "Post #41", "Post #39"]);
  await page.getByLabel("Hiking").uncheck();
  await page.getByLabel("Photography").uncheck();
  await page.getByText("Apply filters").click();
  await expect(page.getByText(/No matching posts/)).toBeVisible();
});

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
    await expect(page.getByText("Native form")).toBeVisible();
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
  await expect(page.getByText("React ready")).toBeVisible();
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
