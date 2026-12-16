import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 75_000,
  workers: 1,
  use: {
    baseURL: process.env.KORIN_E2E_URL,
    viewport: { width: 1440, height: 960 },
    screenshot: "only-on-failure",
    actionTimeout: 8000,
  },
});
