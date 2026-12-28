// Takes the picture of the READMEs from the published page: `pnpm picture`, or
// `pnpm picture http://localhost:5173` for another one. It uses the browser at $PICTURE_BROWSER, or
// the one of `pnpm exec playwright-core install chromium`.
import { writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const url = process.argv[2] ?? "https://bedrock-engineer.github.io/kijkdoos/";
const file = new URL("../../docs/images/sixty5.webp", import.meta.url);
const timeout = 600_000; // without a graphics card a picture takes minutes

const browser = await chromium.launch({ executablePath: process.env.PICTURE_BROWSER });
const page = await browser.newPage({
  viewport: { width: 1440, height: 772 },
  deviceScaleFactor: 2,
});
page.setDefaultTimeout(timeout);

const finished = () =>
  page.waitForFunction(
    () => {
      const { viewer, map } = window;
      const credits = document.getElementById("credits").textContent.split(" · ");
      return credits.length === 3 && viewer.settled && map.map.loaded() && !map.map.isMoving();
    },
    undefined,
    { polling: 1000 },
  );

const showLook = (visible) => page.evaluate((visible) => (window.viewer.look = visible), visible);

console.log(`Waiting for ${url}`);
await page.goto(url);
await page.waitForFunction(() => window.viewer);
await showLook(false); // loading goes much faster without the lines
await finished();
console.log("Selecting a floor");
await page.mouse.click(590, 324); // the terrace of the tenth floor
await page.locator("#properties", { hasText: "IfcSlab" }).waitFor({ timeout: 60_000 });
await showLook(true);
await finished();
await page.mouse.move(0, 0);

const problems = await page.locator("#problems").textContent();
if (problems) {
  throw new Error(problems);
}
const session = await page.context().newCDPSession(page);
const { data } = await session.send("Page.captureScreenshot", { format: "webp", quality: 85 });
await writeFile(file, data, "base64");
await browser.close();
console.log("Wrote docs/images/sixty5.webp");
