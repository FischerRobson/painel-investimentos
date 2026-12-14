// End-to-end tests of the dashboard, always in demo mode (fake data, nothing is saved).
// Starts the already packaged jar (../target/quarkus-app) with its own data folder, never the real data/.
import { defineConfig, devices } from "@playwright/test";

const PORT = 8766;

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    // The app's service worker answers /api/* before page.route (and the Thermometer would hit the real BCB)
    serviceWorkers: "block",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `java -Djava.net.preferIPv4Stack=true -Dquarkus.http.port=${PORT} -Dquarkus.scheduler.enabled=false `
      + `-Dpainel.storage.dir=e2e/.dados -Dpainel.rates-cache-file=e2e/.dados/cache_taxas.json -Dpainel.tesouro-cache-file=e2e/.dados/cache_tesouro.json -jar target/quarkus-app/quarkus-run.jar`,
    cwd: "..",
    url: `http://127.0.0.1:${PORT}/api/version`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
