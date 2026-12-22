import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3011";

export default defineConfig({
  testDir: "./demo",
  testMatch: "review.spec.ts",
  workers: 1, // Both profile cases share one disposable FastAPI reader.
  reporter: "list",
  use: { baseURL, browserName: "chromium" },
  webServer: [
    { command: "sh demo/start.command", env: { DEMO_PORT: "3010" }, url: "http://127.0.0.1:3010/", timeout: 120000 },
    { command: "npm start", url: baseURL },
  ],
});
