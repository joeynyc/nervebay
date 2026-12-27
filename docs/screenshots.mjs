// Rebuilds the README images from invented files in a throwaway home folder.
// Run `npm run build` first, then `node docs/screenshots.mjs`.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const home = fs.mkdtempSync(os.tmpdir() + "/nervebay-demo-");
const root = path.join(import.meta.dirname, "..");
const put = (file, body) => {
  fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
  fs.writeFileSync(path.join(home, file), body);
};
const skill = (dir, description, body = "Follow the steps in order.") =>
  put(
    dir + "/SKILL.md",
    `---\nname: ${path.basename(dir)}\ndescription: ${description}\n---\n# ${path.basename(dir)}\n\n${body}\n`,
  );
put(".codex/AGENTS.md", "# Working style\n\nKeep answers short.\n");
put(".claude/CLAUDE.md", "# Preferences\n\nRun the tests before finishing.\n");
put(".gemini/GEMINI.md", "# Preferences\n\nExplain tradeoffs.\n");
put(".hermes/SOUL.md", "# Voice\n\nFriendly and direct.\n");
const demo = {
  "code-review": "Find bugs before a change ships.",
  "release-notes": "Turn commits into notes people can read.",
  "brand-voice": "Write in a consistent brand voice.",
  "video-script": "Outline and draft a short video.",
  "data-cleanup": "Tidy a messy spreadsheet.",
};
for (const [name, text] of Object.entries(demo))
  skill(".claude/skills/" + name, text);
skill(".codex/skills/code-review", demo["code-review"], "Check tests first.");
skill(".codex/skills/debugging", "Track a bug down to its cause.");
skill(".hermes/skills/brand-voice", demo["brand-voice"]);
skill(".gemini/skills/research", "Compare sources and summarize them.");
skill(".cursor/skills/landing-page", "Design and build a landing page.");
skill(".cursor/skills/write-tests", "Add tests for the code that changed.");
skill(".cursor/skills/fix-build", "Find out why a build fails and fix it.");
skill(
  ".claude/plugins/cache/demo/writer/1.0/skills/headline-ideas",
  "Suggest headlines for an article.",
);
fs.mkdirSync(home + "/.omp/agent/skills", { recursive: true });
fs.symlinkSync(
  fs.realpathSync(home) + "/.claude/skills/data-cleanup",
  home + "/.omp/agent/skills/data-cleanup",
);
const server = spawn(process.execPath, ["server.js"], {
  cwd: root,
  env: { ...process.env, HOME: home, PORT: "42803" },
});
await once(server.stdout, "data");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const shot = async (name) => {
    await page.waitForTimeout(800); // let icons load and animations finish
    await page.screenshot({
      path: path.join(import.meta.dirname, name + ".png"),
    });
  };
  await page.goto("http://127.0.0.1:42803");
  await page.locator(".row").first().waitFor();
  await shot("files");
  await click("Map");
  await shot("map");
  await click("Add skills");
  await click("OMP");
  await page.locator(".finding", { hasText: "headline-ideas" }).click();
  await shot("add");
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(home, { recursive: true, force: true });
}
