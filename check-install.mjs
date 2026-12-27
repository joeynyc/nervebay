import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
const home = fs.realpathSync(fs.mkdtempSync(os.tmpdir() + "/nervebay-test-"));
const src = home + "/.claude/skills/welcome",
  dest = home + "/.omp/agent/skills";
fs.mkdirSync(src, { recursive: true });
fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(
  src + "/SKILL.md",
  "---\nname: welcome\ndescription: sample\n---\nHi",
);
const launch = () =>
  spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: "42802", HOME: home },
  });
let server = launch();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const dialogs = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    d.accept();
  });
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
  // A plugin's skill defaults to a copy, which can be undone.
  const plugin =
    home + "/.claude/plugins/cache/shop/tool/1.0/skills/cachedskill";
  fs.mkdirSync(plugin, { recursive: true });
  fs.writeFileSync(
    plugin + "/SKILL.md",
    "---\nname: cachedskill\ndescription: sample\n---\nHi",
  );
  await click("Rescan");
  await click("Add skills");
  await click("OMP");
  await page.locator(".guided .finding", { hasText: "cachedskill" }).click();
  await page.getByRole("button", { name: "Copy · Recommended" }).waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await click("Add to OMP");
  await page.locator(".install").waitFor({ state: "hidden" });
  assert.ok(!fs.lstatSync(dest + "/cachedskill").isSymbolicLink());
  await click("History");
  await click("Undo copy");
  await page.locator(".foreground").waitFor({ state: "hidden" });
  assert.ok(!fs.existsSync(dest + "/cachedskill"));
  // An outside change asks before restoring over it.
  await click("Files");
  await page.locator(".row", { hasText: "welcome" }).click();
  await click("Edit file");
  await page.locator("textarea").fill("Mine");
  await click("Save changes");
  await page.locator(".editor").waitFor({ state: "hidden" });
  fs.writeFileSync(src + "/SKILL.md", "Outside");
  await click("History");
  await click("Restore");
  await page.locator(".foreground").waitFor({ state: "hidden" });
  assert.ok(fs.readFileSync(src + "/SKILL.md", "utf8").endsWith("Hi"));
  assert.equal(dialogs.filter((m) => /changed since then/.test(m)).length, 1);
  // Typing during a save changes nothing, so no text is lost when it closes.
  const box = page.locator("textarea");
  const saveWhileTyping = async (text, answer) => {
    let finish;
    const typed = new Promise((r) => (finish = r));
    await page.route("**/api", async (route) => {
      if (route.request().postData().includes('"save"')) {
        await typed;
        await answer(route);
      } else await route.continue();
    });
    await box.fill(text);
    const sent = page.waitForRequest((r) => r.postData()?.includes('"save"'));
    await click("Save changes");
    await sent;
    await box.pressSequentially("LOST");
    assert.equal(await box.inputValue(), text);
    finish();
  };
  await page.locator(".row", { hasText: "welcome" }).click();
  await click("Edit file");
  // After a save that fails or is refused, the text stays and can be edited.
  const problem = page.locator(".editor [role=alert]");
  await saveWhileTyping("Kept", (route) => route.abort());
  await problem.waitFor();
  await box.pressSequentially("!");
  assert.equal(await box.inputValue(), "Kept!");
  assert.ok(fs.readFileSync(src + "/SKILL.md", "utf8").endsWith("Hi"));
  await page.unroute("**/api");
  await saveWhileTyping("Saved", (route) => route.continue());
  await page.locator(".editor").waitFor({ state: "hidden" });
  assert.equal(fs.readFileSync(src + "/SKILL.md", "utf8"), "Saved");
  await page.unroute("**/api");
  await page.locator(".row", { hasText: "welcome" }).click();
  await click("Edit file");
  await saveWhileTyping("Refused", (route) => {
    fs.writeFileSync(src + "/SKILL.md", "Outside");
    return route.continue();
  });
  await problem.filter({ hasText: "changed on disk" }).waitFor();
  await box.pressSequentially("!");
  assert.equal(await box.inputValue(), "Refused!");
  assert.equal(fs.readFileSync(src + "/SKILL.md", "utf8"), "Outside");
  await page.unroute("**/api");
  await click("Back");
  // Deleting a skill takes its folder, and History brings it back.
  fs.writeFileSync(src + "/run.sh", "echo hi");
  await click("Rescan");
  await click("Files");
  await page.locator(".row", { hasText: "welcome" }).click();
  await click("Edit file");
  await click("Delete skill");
  await page.getByText(/whole skill folder \(2 files\)/).waitFor();
  await click("Confirm delete");
  await page.locator(".editor").waitFor({ state: "hidden" });
  assert.ok(!fs.existsSync(src));
  await click("History");
  await click("Restore");
  await page.locator(".foreground").waitFor({ state: "hidden" });
  assert.ok(fs.existsSync(src + "/run.sh"));
  // The map is redrawn sharp after a zoom, and its dots still open files.
  await click("Map");
  await page.locator(".area").hover({ position: { x: 20, y: 200 } });
  await page.mouse.wheel(0, -200);
  await page.waitForFunction(() => {
    const { transform, willChange } = document.querySelector(".plane").style;
    return !transform.includes("scale(1)") && !willChange;
  });
  await page.locator("[data-dot]").first().click();
  await page.locator(".editor", { hasText: "cachedskill" }).waitFor();
  await click("Back");
  // A long History opens short, and older changes can still be restored.
  const vault = home + "/.nervebay",
    old = home + "/.claude/skills/old/SKILL.md";
  for (let i = 0; i < 100; i++) {
    const id = "old-" + i;
    fs.writeFileSync(vault + "/" + id, "Version " + i);
    fs.writeFileSync(
      vault + "/" + id + ".json",
      JSON.stringify({
        id,
        name: id,
        time: i,
        op: "save",
        mode: 420,
        real: old,
      }),
    );
  }
  const more = page.locator(".foreground .more");
  await click("History");
  await more.waitFor();
  assert.equal(await page.locator(".record").count(), 80);
  await more.click();
  await more.waitFor({ state: "hidden" });
  assert.ok(await page.locator(".foreground :focus").count());
  await page.locator(".record button").last().click();
  await page.locator(".foreground").waitFor({ state: "hidden" });
  assert.equal(fs.readFileSync(old, "utf8"), "Version 0");
  await click("History");
  await more.waitFor();
  assert.equal(await page.locator(".record").count(), 80);
  // The next launch shows the last list first, then what is on disk now.
  await click("Close history");
  const saved = vault + "/last-list";
  while (!fs.readFileSync(saved, "utf8").includes("skills/old/"))
    await page.waitForTimeout(50);
  server.kill();
  await once(server, "exit");
  fs.rmSync(home + "/.claude/skills/old", { recursive: true });
  fs.mkdirSync(home + "/.claude/skills/fresh");
  fs.writeFileSync(home + "/.claude/skills/fresh/SKILL.md", "New");
  server = launch();
  await once(server.stdout, "data");
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/api", async (route) => {
    if (route.request().postData().includes('"scan"')) await held;
    await route.continue();
  });
  await page.reload();
  const row = (path) => page.locator(".row", { has: page.getByTitle(path) });
  await row("~/.claude/skills/old/SKILL.md").waitFor();
  await page.locator("footer", { hasText: "Scanning…" }).waitFor();
  const search = page.getByRole("searchbox");
  await search.fill("SKILL");
  await row("~/.claude/skills/old/SKILL.md").click();
  await page.locator(".editor").waitFor();
  release();
  await page.getByText(/can't be found/).waitFor();
  await click("Back");
  await row("~/.claude/skills/fresh/SKILL.md").waitFor();
  assert.equal(await row("~/.claude/skills/old/SKILL.md").count(), 0);
  assert.equal(await search.inputValue(), "SKILL");
  // If the first scan fails, the old list says so until a scan works.
  await page.route("**/api", (route) =>
    route.request().postData().includes('"scan"')
      ? route.abort()
      : route.continue(),
  );
  await page.reload();
  await page.getByText(/may be out of date/).waitFor();
  assert.ok(await page.locator(".row").count());
  await page.unroute("**/api");
  await click("Rescan");
  await page.getByText(/may be out of date/).waitFor({ state: "hidden" });
  await page.getByText("Stored on this Mac").waitFor();
  console.log("Install, copy, undo and restore passed");
} finally {
  server.kill();
  await browser.close();
  fs.rmSync(home, { recursive: true, force: true });
}
