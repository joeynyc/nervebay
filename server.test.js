import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
test("inventory, shared files, conflicting edits, delete and recovery", async (t) => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-"));
  const dir = h + "/.agents/skills/demo",
    file = dir + "/SKILL.md";
  for (const d of [dir, h + "/.claude/skills", h + "/.hermes/skills/.archive"])
    fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(file, "original");
  fs.writeFileSync(h + "/.claude/CLAUDE.md", "hello");
  fs.writeFileSync(h + "/.hermes/skills/.archive/SKILL.md", "ignore");
  fs.symlinkSync(dir, h + "/.claude/skills/demo");
  const child = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, HOME: h, PORT: "43829" },
  });
  t.after(() => {
    child.kill();
    fs.rmSync(h, { recursive: true, force: true });
  });
  await once(child.stdout, "data");
  const url = "http://127.0.0.1:43829";
  async function call(op, args = {}, origin = url) {
    const r = await fetch(url + "/api", {
      method: "POST",
      headers: { origin, "X-Orbit": "1" },
      body: JSON.stringify({ op, ...args }),
    });
    return r.json();
  }
  assert.ok((await call("scan", {}, "https://example.com")).error);
  const { files } = await call("scan");
  assert.equal(files.length, 2);
  const { id, version, paths } = files.find((f) => f.kind === "Skill");
  assert.equal(paths.length, 2);
  fs.mkdirSync(h + "/.omp/agent/skills", { recursive: true });
  fs.symlinkSync(h + "/absent", h + "/.omp/agent/skills/broken");
  const audit = await call("scan");
  assert.equal(audit.broken.length, 1);
  assert.equal(
    audit.files.find((f) => f.id === id).issue,
    "Missing or unclosed YAML header",
  );
  assert.ok((await call("link", { id, version, target: "../outside" })).error);
  assert.ok((await call("link", { id, version, target: "Claude Code" })).error);
  assert.ok(
    (await call("link", { id, version: "stale", target: "OMP" })).error,
  );
  const link = h + "/.omp/agent/skills/demo";
  fs.mkdirSync(link);
  assert.ok((await call("link", { id, version, target: "OMP" })).error);
  fs.rmdirSync(link);
  fs.writeFileSync(dir + "/helper.txt", "sidecar");
  const linked = await call("link", { id, version, target: "OMP" });
  assert.ifError(linked.error);
  assert.equal(linked.files.find((f) => f.id === id).paths.length, 3);
  assert.equal(fs.readFileSync(link + "/helper.txt", "utf8"), "sidecar");
  const entry = (await call("history"))[0];
  assert.equal(entry.op, "link");
  await call("restore", { id: entry.id });
  assert.equal(fs.existsSync(link), false);
  assert.equal(fs.readFileSync(file, "utf8"), "original");
  await call("save", { id, version, body: "new 🪐" });
  assert.equal(
    fs.readFileSync(h + "/.claude/skills/demo/SKILL.md", "utf8"),
    "new 🪐",
  );
  assert.ok((await call("delete", { id, version })).error);
  await call("delete", { id, version: (await call("read", { id })).version });
  assert.equal(fs.existsSync(file), false);
  const history = await call("history");
  for (const op of ["delete", "save"])
    await call("restore", { id: history.find((b) => b.op === op).id });
  assert.equal(fs.readFileSync(file, "utf8"), "original");
  assert.equal((await call("history")).length, 0);
});
