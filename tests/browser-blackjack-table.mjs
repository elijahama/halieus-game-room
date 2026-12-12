import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import test from "node:test";
import { table } from "./fixtures/private-tables.mjs";

test("Blackjack seat, lobby and observer controls", async t => {
  const shuffle = t.mock.method(Math, "random", () => 0.999999);
  const { view, send } = table(t, "blackjack", "CARDS", 2);
  const lobby = view("p0"), observerLobby = view();
  send("p0", "start");
  const host = view("p0"), waiting = view("p1"), observer = view();
  send("p0", "action", { action: "stand" });
  const secondTurn = view("p1");
  send("p1", "action", { action: "stand" });
  const settled = view("p0"), settledObserver = view();
  shuffle.mock.restore();

  const root = resolve(import.meta.dirname, "..");
  const temp = mkdtempSync(join(tmpdir(), "hgr-blackjack-browser-"));
  let browser;
  try {
    const main = readFileSync(resolve(root, "client/src/main.tsx"), "utf8");
    const css = [...main.matchAll(/^import "[^"]+\.css";/gm)].map(m => m[0]).join("\n");
    await build({
      stdin: { contents: css + '\nimport "../../tests/fixtures/blackjack-screen.tsx";', resolveDir: resolve(root, "client/src") },
      bundle: true, platform: "browser", format: "iife", jsx: "automatic", outfile: join(temp, "blackjack.js"),
      define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
      loader: { ".svg": "dataurl", ".png": "dataurl", ".webp": "dataurl", ".woff": "dataurl", ".woff2": "dataurl" },
      plugins: [{ name: "public-assets", setup(build) { build.onResolve({ filter: /^\// }, args => ({ path: args.path, external: true })); } }], logLevel: "silent",
    });
    browser = await chromium.launch({ headless: true, executablePath: process.env.HGR_BROWSER_EXECUTABLE || undefined });
    const page = await browser.newPage({ reducedMotion: "reduce", locale: "en-GB" });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // Give the real menu access to origin-scoped storage while keeping the test offline.
    await page.route("**/*", route => route.request().url() === "http://hgr.test/" ? route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>',
    }) : route.abort());
    await page.goto("http://hgr.test/");
    await page.addStyleTag({ path: join(temp, "blackjack.css") });
    await page.addScriptTag({ path: join(temp, "blackjack.js") });
    const show = async state => page.evaluate(state => window.showTable(state), state);
    const button = name => page.getByRole("button", { name, exact: true });
    const assertFits = async locator => {
      await locator.evaluate(el => el.scrollIntoView({ behavior: "instant", block: "center" }));
      const fits = await locator.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= window.innerWidth && rect.top >= 0 && rect.bottom <= window.innerHeight;
      });
      assert.ok(fits, String(locator) + " must fit after scrolling");
    };
    const key = page.getByText("PRIOR-SEAT", { exact: true });
    const menu = page.locator(".game-menu-modal");
    const checkMenu = async (player, host) => {
      await button("Menu").click();
      await menu.waitFor();
      assert.equal(await key.count(), Number(player));
      assert.equal(await menu.getByText("Forfeit seat").count(), Number(player));
      assert.equal(await menu.getByText("End table").count(), Number(host));
      if (player) {
        await assertFits(key);
        await menu.getByRole("button", { name: "Copy" }).click({ trial: true });
      }
      await menu.locator(".modal-heading-row button").click();
    };
    for (const [width, height] of [[320, 568], [1280, 720]]) {
      await page.setViewportSize({ width, height });
      await show(lobby);
      assert.ok(await key.isVisible());
      await button("Deal first hand").click();
      await show(observerLobby);
      assert.equal(await key.count(), 0);
      assert.equal(await page.locator(".rebuild-host-controls").count(), 0);
      await show(host);
      assert.equal(await page.locator(".rebuild-blackjack-seats .rebuild-card:not(.is-back)").count(), 2);
      assert.equal(await page.getByLabel("Hidden player card").count(), 2);
      assert.equal(await page.getByLabel("Hidden dealer card").count(), 1);
      await assertFits(page.locator(".rebuild-blackjack-seats article.is-you .rebuild-hand"));
      for (const label of ["Hit", "Stand", "Double"]) {
        await button(label).click();
        await assertFits(button(label));
      }
      assert.deepEqual(await page.evaluate(() => window.actions.splice(0)), ["deal", "hit", "stand", "double"]);
      await checkMenu(true, true);
      await show(waiting);
      for (const label of ["Hit", "Stand", "Double"]) assert.ok(await button(label).isDisabled());
      await checkMenu(true, false);
      await show(secondTurn);
      await button("Stand").click();
      assert.deepEqual(await page.evaluate(() => window.actions.splice(0)), ["stand"]);
      await show(observer);
      assert.equal(await page.locator(".rebuild-action-grid, .rebuild-blackjack-seats .rebuild-card:not(.is-back)").count(), 0);
      assert.equal(await page.getByLabel("Hidden player card").count(), 4);
      assert.equal(await page.getByLabel("Hidden dealer card").count(), 1);
      await checkMenu(false, false);
      await show(settled);
      await button("Deal next hand").click();
      assert.deepEqual(await page.evaluate(() => window.actions.splice(0)), ["next"]);
      await show(settledObserver);
      assert.equal(await button("Deal next hand").count(), 0);
      assert.equal(await page.getByLabel("Hidden dealer card").count(), 0);
      assert.equal(await page.getByLabel("Hidden player card").count(), 4);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(await page.evaluate(() => window.actions), []);
      console.log("PASS Blackjack controls and private hands at", width, height);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    rmSync(temp, { recursive: true, force: true });
  }
});
