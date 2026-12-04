// Records the README hero clip: one real move + decoy, a guess, and a reveal against the Medium bot.
//   node scripts/record-hero.mjs <url> <outDir>   (then convert the .webm with ffmpeg)
import { chromium } from "playwright";
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1180, height: 760 }, recordVideo: { dir: out, size: { width: 1180, height: 760 } } });
const page = await context.newPage();
// Skip the rules that open on a first visit.
await page.addInitScript(() => localStorage.setItem("amnesia-chess:rules-seen", "1"));
const t00 = Date.now();
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.goto(url);
await page.getByRole("button", { name: /Play a Bot/ }).click();
await page.getByRole("radio", { name: /Medium/ }).click();
await page.getByRole("radio", { name: "White" }).click();
await page.getByRole("button", { name: "Start game" }).click();
const sq = (s) => page.locator(`[data-square=${s}]`);
const move = async (a, b) => { await sq(a).click(); await page.waitForTimeout(350); await sq(b).click(); await page.waitForTimeout(700); };
const waitMine = () => page.waitForFunction(() => document.querySelector(".movable-square"), null, { timeout: 20000 });
await page.waitForTimeout(600);
const t0 = Date.now() - t00;
await move("e2", "e4"); await move("d2", "d4");
await waitMine(); await page.waitForTimeout(1600);
await page.locator(".call-it-button").first().click(); await page.waitForTimeout(900);
await move("g1", "f3");
await page.waitForTimeout(2600);
await move("b1", "c3");
await waitMine(); await page.waitForTimeout(2200);
console.log(JSON.stringify({ startS: t0 / 1000, endS: (Date.now() - t00) / 1000 }));
await context.close(); await browser.close();
