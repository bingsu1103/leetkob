import { defineConfig, devices } from "@playwright/test";

const port = 43971;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "tsx e2e/support/test-server.ts",
    env: { LEETKOB_E2E_PORT: String(port) },
    url: `${baseURL}/health`,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    reuseExistingServer: false,
  },
});
