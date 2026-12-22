import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
const home = fs.mkdtempSync(os.tmpdir() + "/nervebay-test-");
const src = home + "/.claude/skills/welcome",
  dest = home + "/.omp/agent/skills";
fs.mkdirSync(src, { recursive: true });
fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(
  src + "/SKILL.md",
  "---\nname: welcome\ndescription: sample\n---\nHi",
);
const server = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: "42802", HOME: home },
});
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  page.on("dialog", (d) => d.accept());
  await page.goto("http://127.0.0.1:42802");
  await page.waitForSelector(".row");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await click("Add skills");
  await click("OMP");
  await page.locator(".guided .finding").first().click();
  await click("Read skill");
  await click("Back");
  await click("Add to OMP");
  await page.getByText(/No skills to add/).waitFor();
  assert.equal(fs.realpathSync(dest + "/welcome"), fs.realpathSync(src));
  await click("Files");
  await page.locator(".row").first().click();
  await click("Edit file");
  await page.locator("textarea").fill("Changed");
  await click("Review changes");
  await page.getByText(/Save changes to the shared original/).waitFor();
  assert.ok(fs.readFileSync(src + "/SKILL.md", "utf8").endsWith("Hi"));
  await click("Save for all");
  await page.locator(".editor").waitFor({ state: "hidden" });
  assert.equal(fs.readFileSync(dest + "/welcome/SKILL.md", "utf8"), "Changed");
  await click("History");
  await click("Restore");
  await page.locator(".foreground").waitFor({ state: "hidden" });
  assert.ok(fs.readFileSync(src + "/SKILL.md", "utf8").endsWith("Hi"));
  await click("History");
  await click("Undo link");
  await page.locator(".foreground").waitFor({ state: "hidden" });
  assert.ok(
    !fs.existsSync(dest + "/welcome") && fs.existsSync(src + "/SKILL.md"),
  );
  console.log("Install and undo passed");
} finally {
  server.kill();
  await browser.close();
  fs.rmSync(home, { recursive: true, force: true });
}
