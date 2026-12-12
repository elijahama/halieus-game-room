import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { pokerMatchViews } from "./fixtures/poker-table.mjs";

const views = pokerMatchViews();
const root = resolve(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "hgr-poker-browser-"));
let browser;
try {
  const main = readFileSync(resolve(root, "client/src/main.tsx"), "utf8");
  const css = [...main.matchAll(/^import "[^"]+\.css";/gm)].map(m => m[0]).join("\n");
  await build({
    stdin: { contents: css + '\nimport "../../tests/fixtures/poker-screen.tsx";', resolveDir: resolve(root, "client/src") },
    bundle: true, platform: "browser", format: "iife", jsx: "automatic", outfile: join(temp, "poker.js"),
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
  await page.addStyleTag({ path: join(temp, "poker.css") });
  await page.addScriptTag({ path: join(temp, "poker.js") });
  const show = async state => page.evaluate(state => window.showTable(state), state);
  await show(views.turn);
  await page.evaluate(async () => { await document.fonts.ready; });
  const button = name => page.getByRole("button", { name, exact: true });
  const input = page.getByRole("spinbutton", { name: "Raise amount" });
  const raise = page.locator(".poker-raise-submit");
  const screens = process.env.HGR_POKER_SCREENSHOTS;
  if (screens) mkdirSync(screens, { recursive: true });
  for (const [width, height, text = 100] of [
    [320,568], [390,844], [701,360], [780,360], [800,1280], [1024,768],
    [1181,600], [1280,720], [1440,900,125],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(size => {
      document.documentElement.style.fontSize = size + "%";
      window.scrollTo(0, 0);
      document.querySelector(".poker-page").scrollTop = 0;
      document.querySelector(".poker-actions-workspace").scrollTop = 0;
      document.getAnimations().forEach(a => { if (a.effect.getTiming().iterations !== Infinity) a.finish(); });
    }, text);
    const geometry = await page.evaluate(() => {
      const rect = e => e.getBoundingClientRect();
      const seats = [...document.querySelectorAll(".poker-seat")];
      const board = rect(document.querySelector(".poker-board-cards"));
      const intersects = (a,b) => a.left < b.right-1 && a.right > b.left+1 && a.top < b.bottom-1 && a.bottom > b.top+1;
      const overlaps = seats.filter((seat, i) => intersects(rect(seat), board)
        || seats.slice(i+1).some(other => intersects(rect(seat), rect(other))));
      const overflow = [...document.querySelectorAll(".poker-seat, .poker-control-panel, .poker-action-row, .poker-raise-step-row, .poker-pot-shortcuts, .poker-bet-commit-row, .poker-side-tabs button")]
        .filter(el => el.scrollWidth > el.clientWidth+1).map(el => el.className);
      return {
        width: innerWidth, panel: document.querySelector(".poker-control-panel").clientWidth,
        overlap: overlaps.map(e => e.className), overflow, scrollWidth: document.documentElement.scrollWidth,
      };
    });
    assert.deepEqual(geometry.overlap, [], JSON.stringify(geometry));
    assert.deepEqual(geometry.overflow, [], JSON.stringify(geometry));
    assert.ok(geometry.scrollWidth <= width+1);
    assert.equal(await page.locator(".poker-seat").count(), 8);
    assert.equal(await page.locator(".poker-board-cards .poker-card-face").count(), 4);
    assert.equal(await page.locator(".poker-private-hand .poker-card-face").count(), 2);
    assert.equal(await page.locator(".poker-seat:not(.poker-seat-0) .poker-card-face").count(), 0);
    assert.deepEqual(await page.locator(".poker-pot-layers > span").evaluateAll(layers =>
      layers.map(layer => [layer.firstChild.textContent, layer.lastChild.textContent])),
      [["Main pot", "35,200"], ["Side pot 1", "300"]]);
    await page.locator(".poker-seat-0").scrollIntoViewIfNeeded();
    assert.ok(await page.locator(".poker-seat-0").evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.top >= -1 && rect.bottom <= innerHeight+1;
    }), "The near seat must be reachable at " + width);
    if (screens) await page.screenshot({ path: join(screens, width + "-turn.png"), fullPage: true });
    assert.equal(await button("Call").isDisabled(), true);
    assert.equal(await button("Check").isEnabled(), true);
    await input.fill("");
    await input.pressSequentially("240");
    assert.equal(await input.inputValue(), "240");
    await raise.click();
    assert.deepEqual(await page.evaluate(() => window.pokerActions.pop()), ["raise", 240]);
    console.log("PASS Poker match geometry and keyboard entry", width, height, text, geometry.panel);
  }
  for (const invalid of ["", "49", "501", "100.5"]) {
    await input.fill(invalid);
    assert.equal(await raise.isDisabled(), true);
  }
  await input.fill("50");
  await button("−10").click();
  assert.equal(await input.inputValue(), "50");
  await button("Pot").click();
  assert.equal(await input.inputValue(), "500");
  await button("+5").click();
  assert.equal(await input.inputValue(), "500");
  await button("Check").click();
  await button("All-in").click();
  await show(views.preflop);
  assert.equal(await page.locator(".poker-pot-layers").count(), 0, "Blinds are not side pots");
  assert.equal(await button("Check").isDisabled(), true);
  await button("Fold").click();
  await button("Call 50").click();
  assert.deepEqual(await page.evaluate(() => window.pokerActions.splice(0)),
    [["check", null], ["all-in", null], ["fold", null], ["call", null]]);
  await button("−10").focus();
  for (const target of [button("−5"), input, button("+5"), button("+10"), button("½ pot")]) {
    await page.keyboard.press("Tab");
    assert.ok(await target.evaluate(el => el === document.activeElement), "Keyboard follows adjustment order");
  }
  for (const [label, expected] of [["½ pot",100], ["¾ pot",106], ["Pot",125]]) {
    await button(label).click();
    assert.equal(await input.inputValue(), String(expected));
  }
  await show(views.waiting);
  const cap = page.getByRole("spinbutton", { name: "Auto-call maximum" });
  await cap.fill("50");
  await button("Auto Call").click();
  await show(views.facingRaise);
  await button("Call 600").waitFor();
  assert.equal(await cap.inputValue(), "50", "A new bet must not change the elected auto-call maximum");
  assert.deepEqual(await page.evaluate(() => window.pokerActions), []);
  await button("Menu").click();
  await page.getByRole("dialog", { name: "Game menu" }).waitFor();
  assert.equal(await page.getByText("FIXTURE-SEAT", { exact: true }).count(), 1);
  await button("Close Poker menu").click();
  await show(views.spectator);
  await page.locator(".poker-side-players").waitFor();
  assert.ok(await button("Actions").isDisabled());
  assert.equal(await page.locator(".poker-actions, .poker-private-hand, .poker-seat .poker-card-face").count(), 0);
  assert.equal(await page.locator(".poker-side-players article").count(), 8);
  await button("Menu").click();
  await page.getByRole("dialog", { name: "Game menu" }).waitFor();
  assert.equal(await page.getByText("FIXTURE-SEAT", { exact: true }).count(), 0, "A prior seat key must not appear in spectator menus");
  await button("Close Poker menu").click();
  await page.evaluate(state => window.showTable(state, "Disconnected"), views.turn);
  await button("Actions").click();
  assert.equal(await page.locator(".poker-actions, .poker-auto-panel, .poker-autopilot-compact").count(), 0);
  await show(views.turn);
  await button("Check").waitFor();
  assert.ok(await button("Auto Call").evaluate(el => !el.classList.contains("active")));
  assert.deepEqual(await page.evaluate(() => window.pokerActions), []);
  assert.deepEqual(errors, []);
  console.log("PASS Poker raise limits, shortcuts, manual actions, auto-call ceiling and spectator privacy");
} finally {
  await browser?.close();
  rmSync(temp, { recursive: true, force: true });
}
