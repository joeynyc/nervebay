import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1430, height: 900 } });
  p.on("pageerror", (e) => console.error(e.message));
  await p.goto("http://127.0.0.1:42731");
  await p.waitForSelector(".row", { timeout: 6000 });
  await p.screenshot({ path: "/tmp/orbit.png" });
  await p.getByRole("button", { name: "Map", exact: true }).click();
  await p.locator(".node").first().click();
  await p.locator(".row").first().click();
  await p.getByText("Edit file").click({ timeout: 3000 });
  console.log("editor", await p.locator("textarea").count());
  await p.getByText("Back", { exact: true }).click();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.screenshot({ path: "/tmp/mobile.png" });
} finally {
  await browser.close();
}
