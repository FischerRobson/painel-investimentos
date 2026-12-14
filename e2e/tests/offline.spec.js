// Service worker: after the first visit, the app opens without internet (index.html, the build assets and the glossary
// are stored). The other tests block the service worker; this one allows it.
import { test, expect, go } from "./base.js";

test.use({ serviceWorkers: "allow" });

test("offline, the app opens from the stored copy", async ({ page, context }) => {
  await go(page, "/glossario");
  await expect(page.getByText(/^\d+ termos para consultar/)).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now the page is controlled by the service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByText(/^\d+ termos para consultar/)).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Meus Investimentos" })).toBeVisible();
  await expect(page.getByText(/^\d+ termos para consultar/)).toBeVisible();
  await context.setOffline(false);
});
