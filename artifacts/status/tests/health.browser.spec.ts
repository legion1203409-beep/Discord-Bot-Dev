import { expect, test } from "@playwright/test";

const online = {
  botOnline: true, shardStatus: "ready", botUptime: 120,
  oracleReplyMode: "full", oracleReplyReason: "active",
  alertsConfigured: true, alertThresholdMs: 300_000,
};

test("health shows API failure explicitly and recovers on the next poll", async ({ page }) => {
  await page.clock.install();
  let available = false;
  await page.route("**/api/healthz", (route) => route.fulfill({
    status: available ? 200 : 503, json: available ? online : { error: "unavailable" },
  }));
  await page.goto("/#ops");
  await expect(page.getByText("Stare necunoscută", { exact: true })).toBeVisible();
  await expect(page.getByText("Alerte: OPRITE", { exact: true })).toHaveCount(0);
  available = true;
  await page.clock.fastForward(16_000);
  await expect(page.getByText("Online", { exact: true })).toBeVisible();
  await expect(page.getByText("Alerte: ACTIVE", { exact: true })).toBeVisible();
});

test("an offline bot is not shown as able to reply", async ({ page }) => {
  await page.route("**/api/healthz", (route) => route.fulfill({
    json: { ...online, botOnline: false, shardStatus: "reconnecting" },
  }));
  await page.goto("/#ops");
  await expect(page.getByText("Offline", { exact: true })).toBeVisible();
  await expect(page.getByText("Bot deconectat", { exact: true })).toBeVisible();
  await expect(page.getByText("Complet (active)", { exact: true })).toHaveCount(0);
});

test("a stalled health request stops showing loading after the deadline", async ({ page }) => {
  await page.clock.install();
  await page.route("**/api/healthz", () => {});
  await page.goto("/#ops");
  await page.clock.fastForward(11_000);
  await expect(page.getByText("Stare necunoscută", { exact: true })).toBeVisible();
});
