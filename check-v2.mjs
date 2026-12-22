import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1370, height: 840 } });
  p.setDefaultTimeout(4500);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  await p.goto("http://127.0.0.1:" + (process.env.PORT || 42731));
  await p.waitForSelector(".row");
  const shot = async (name) =>
    p.screenshot({ path: "/tmp/orbit-" + name + ".png" });
  const button = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await shot("files");
  await button("Map");
  await p.locator(".relations select").selectOption("Shared");
  await p.locator(".node").first().click();
  await shot("shared");
  await button("Review");
  await shot("health");
  await p.locator(".checks button").nth(1).click();
  await p.locator(".finding").first().click();
  await p.waitForSelector(".patch span");
  await shot("compare");
  await button("Close");
  await button("Add skills");
  await shot("add");
  await button("Compare all apps");
  await shot("matrix");
  await p.locator("td button:not(.present)").first().click();
  await p.waitForSelector(".install");
  await button("Close");
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("phone");
  await button("Review");
  await shot("phhealth");
  await button("Map");
  await shot("phmap");
  await button("Files");
  await shot("phfiles");
  await button("Add skills");
  await shot("phadd");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
