import { defineConfig } from "@playwright/test";

const CHROME_EXEC = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  use: {
    baseURL: "http://127.0.0.1:8012",
    headless: true,
    launchOptions: CHROME_EXEC ? { executablePath: CHROME_EXEC } : undefined,
  },
  webServer: {
    command: "python3 -m http.server 8012 --bind 127.0.0.1 --directory static",
    port: 8012,
    reuseExistingServer: false,
    timeout: 20_000,
  },
});
