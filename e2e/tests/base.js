// Test base: demo mode on, Thermometer and Tesouro Direto with fixed data, and failure on any JavaScript error.
// Selectors use role and text (not ids), the way a person would find things on screen.
import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const THERMOMETER = readFileSync(new URL("../fixtures/thermometer.json", import.meta.url), "utf8");
// Snapshot of the Tesouro Transparente CSV from 2026-11-19 (Prefixado, IPCA+, IPCA+ with coupons and Selic)
export const TREASURY = readFileSync(new URL("../fixtures/treasury.json", import.meta.url), "utf8");

// One trading day per business day over the last 2 years, with the price rising slowly
const CLOSING_PRICES = (() => {
  const out = [];
  const today = new Date();
  for (let i = 730; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    out.push({ data: d.toLocaleDateString("sv-SE"), fechamento: Math.round((20 + out.length * 0.01) * 100) / 100 });
  }
  return out;
})();

export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    // Turns demo mode on only on the tab's first load (leaving the demo reloads the page and must stick)
    await page.addInitScript(() => {
      if (sessionStorage.getItem("e2e-demo")) return;
      sessionStorage.setItem("e2e-demo", "1");
      localStorage.setItem("demo", "1");
    });
    // The Thermometer stays outside demo mode (public BCB data); here it comes from a fixed snapshot.
    await page.route("**/api/termometro", r => r.fulfill({ contentType: "application/json", body: THERMOMETER }));
    await page.route("**/api/tesouro", r => r.fulfill({ contentType: "application/json", body: TREASURY }));
    // Quotes for the Position page: a fixed daily series (no Yahoo call)
    await page.route("**/api/precos/**", r => r.fulfill({ contentType: "application/json", body: JSON.stringify(CLOSING_PRICES) }));
    await use(page);
    expect(errors, "JavaScript errors on the page").toEqual([]);
  },
});

export const go = (page, path) => page.goto(path);

export { expect };
