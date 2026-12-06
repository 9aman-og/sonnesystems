"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { after, before, test } = require("node:test");
const { chromium } = require("playwright");

const origin = "http://127.0.0.1:4185";
const root = path.resolve(__dirname, "..");
let server;
let browser;

before(async () => {
  server = spawn("python3", ["-m", "http.server", "4185", "--bind", "127.0.0.1", "--directory", root], { stdio: "ignore" });
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await fetch(origin + "/").then(response => response.ok, () => false)) {
      browser = await chromium.launch();
      return;
    }
    await delay(100);
  }
  throw new Error("Local site did not start");
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
});

async function noHorizontalOverflow(page) {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    "Horizontal overflow on " + page.url()
  );
}

for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 690 }]) {
  test("guest app and research demo routes at " + viewport.width + " pixels", { timeout: 45000 }, async () => {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    try {
      await context.route(url => url.origin !== origin, route => route.abort());
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));

      await page.goto(origin + "/lyfe/");
      const guest = page.getByRole("button", { name: "Continue on this device" });
      await page.locator("#auth-gate:not([hidden]), #main .lyfe-today").first().waitFor();
      if (await guest.isVisible()) await guest.click();
      await page.locator("#lyfe-today-title").waitFor();
      await page.getByRole("textbox", { name: "Task title" }).fill("Review the demo");
      await page.locator(".lyfe-today-queue").getByRole("button", { name: "Add", exact: true }).click();
      await page.locator(".lyfe-today-queue").getByText("Review the demo", { exact: true }).waitFor();
      await noHorizontalOverflow(page);
      await page.locator("#nav [data-view='sol']").click();
      await page.getByRole("textbox", { name: "Message Aero" }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), "main");

      await page.goto(origin + "/lyfe/connect.html#%22%5B");
      const onboarding = page.getByRole("dialog", { name: "Set up Lyfe Connect" });
      const enter = onboarding.getByRole("button", { name: "Enter Connect" });
      await enter.waitFor();
      assert.ok(await page.locator("#connect-app").evaluate(element => element.inert));
      const button = await enter.boundingBox();
      assert.ok(button && button.y >= 0 && button.y + button.height <= viewport.height);
      await enter.click();
      await page.locator("#discover-title").waitFor();
      await noHorizontalOverflow(page);
      const settings = page.getByRole("button", { name: "Open Connect settings" });
      await settings.click();
      await page.locator("#modal-root [role='dialog']").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("#modal-root [role='dialog']").waitFor({ state: "hidden" });
      assert.equal(await settings.evaluate(element => element === document.activeElement), true);

      await page.goto(origin + "/altpsi/app/#/work/%E0%A4");
      await page.locator(".route-head h1").waitFor();
      assert.equal(await page.locator(".fatal-state").count(), 0);
      await page.locator(".context-button").click();
      await page.locator("#overlay-root [role='dialog']").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".context-button").evaluate(element => element === document.activeElement), true);
      await noHorizontalOverflow(page);

      await page.goto(origin + "/lab/");
      const spikes = page.locator("#spiking-mammal");
      for (let tick = 0; tick < 4; tick++) await spikes.getByRole("button", { name: "Step", exact: true }).click();
      assert.equal(await spikes.locator("[data-decision]").textContent(), "Cat-like");
      assert.equal(await spikes.locator("[data-counter]").textContent(), "4 / 16 ticks");
      assert.ok(await spikes.locator("canvas").evaluate(canvas => canvas.width > 200));
      await spikes.getByLabel("Input signal").selectOption("mixed");
      assert.equal(await spikes.locator("[data-counter]").textContent(), "0 / 16 ticks");

      const eos = page.locator("#eos");
      for (let tick = 0; tick < 7; tick++) await eos.getByRole("button", { name: "Step", exact: true }).click();
      assert.equal(await eos.locator("[data-decision]").textContent(), "Commit");
      assert.match(await eos.locator("[data-receipt]").textContent(), /Committed 0\.83 at tick 7/);
      await noHorizontalOverflow(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}
