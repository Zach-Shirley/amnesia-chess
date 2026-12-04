// Phone-width play-through: taps through a few turns against the Easy bot at 375x812 with touch
// emulation, guessing A or B with "Call it" each turn, and saves screenshots.
//   node scripts/mobile-check.mjs [url] [outDir]
import { chromium, devices } from "playwright";

const url = process.argv[2] ?? "http://127.0.0.1:5173/";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["iPhone 13"], viewport: { width: 375, height: 812 } });
const page = await context.newPage();
// Skip the rules that open on a first visit.
await page.addInitScript(() => localStorage.setItem("amnesia-chess:rules-seen", "1"));
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));

await page.goto(url);
await page.getByRole("button", { name: /Play a Bot/ }).tap();
await page.getByRole("radio", { name: /Easy/ }).tap();
await page.getByRole("button", { name: "Start game" }).tap();

const results = [];
for (let turn = 0; turn < 8; turn += 1) {
  await page.waitForFunction(() => document.querySelector(".movable-square") || document.querySelector(".modal-dialog"), null, { timeout: 20000 });
  if (await page.locator(".modal-dialog").count()) break;
  const guess = page.locator(".call-it-button");
  if (await guess.count()) await guess.nth(turn % 2).tap();
  if (turn === 2) await page.screenshot({ path: `${out}/mobile-guess.png` });
  // Real move, then decoy (two pick-and-place taps each; retry if a move is rejected).
  for (let step = 0; step < 2; step += 1) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const movable = page.locator(".movable-square");
      const n = await movable.count();
      if (!n) break;
      await movable.nth(Math.floor(Math.random() * n)).tap();
      const targets = page.locator(".legal-square");
      const t = await targets.count();
      if (!t) continue;
      await targets.nth(Math.floor(Math.random() * t)).tap();
      const promotion = page.locator("[data-promotion=queen]");
      if (await promotion.count()) await promotion.tap();
      if (step === 0 && turn === 3) await page.screenshot({ path: `${out}/mobile-reveal.png` });
      await page.waitForTimeout(250);
      const prompt = await page.locator(".turn-status").textContent();
      if (!/not legal/.test(prompt ?? "")) break;
    }
    // A check or forced move skips the decoy step.
    if (!/decoy/i.test((await page.locator(".turn-status").textContent()) ?? "")) break;
  }
  const res = await page.locator(".call-it-result").textContent().catch(() => null);
  if (res) results.push(res);
}
await page.screenshot({ path: `${out}/mobile-end.png`, fullPage: true });
const score = await page.locator(".call-it-score").textContent().catch(() => null);
console.log(JSON.stringify({ results, score, errors }, null, 2));
await browser.close();
if (errors.length) process.exit(1);
