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
  const entry = (await call("history")).items[0];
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
  assert.equal(fs.existsSync(dir), false);
  const { items: history } = await call("history");
  for (const op of ["delete", "save"])
    await call("restore", { id: history.find((b) => b.op === op).id });
  assert.equal(fs.readFileSync(file, "utf8"), "original");
  assert.equal((await call("history")).items.length, 0);
});

// Starts NerveBay against a throwaway home folder.
async function start(t, port) {
  const h = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "nervebay-")),
  );
  const skill = (dir, body) => {
    fs.mkdirSync(path.join(h, dir), { recursive: true });
    const file = path.join(h, dir, "SKILL.md");
    fs.writeFileSync(
      file,
      body ||
        "---\nname: " + path.basename(dir) + "\ndescription: x\n---\noriginal",
    );
    return file;
  };
  fs.mkdirSync(h + "/.omp/agent/skills", { recursive: true });
  const child = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, HOME: h, PORT: String(port) },
  });
  t.after(() => {
    child.kill();
    fs.rmSync(h, { recursive: true, force: true });
  });
  await once(child.stdout, "data");
  const url = "http://127.0.0.1:" + port;
  const call = async (op, args = {}) =>
    (
      await fetch(url + "/api", {
        method: "POST",
        headers: { origin: url, "X-Orbit": "1" },
        body: JSON.stringify({ op, ...args }),
      })
    ).json();
  const find = async (name) =>
    (await call("scan")).files.find((f) => f.name === name);
  const ok = async (op, args) => {
    const r = await call(op, args);
    assert.ifError(r.error);
    return r;
  };
  return { h, skill, call, find, ok };
}
const read = (f) => fs.readFileSync(f, "utf8");

test("restore works after outside changes, and forcing it is undoable", async (t) => {
  const { skill, call, find, ok } = await start(t, 43830);
  const file = skill(".claude/skills/a"),
    original = read(file);
  const { id, version } = await find("a");
  await ok("save", { id, version, body: "mine" });
  fs.writeFileSync(file, "someone else");
  const edit = (await call("history")).items[0];
  assert.equal((await call("restore", { id: edit.id })).conflict, true);
  assert.equal(read(file), "someone else");
  await ok("restore", { id: edit.id, force: true });
  assert.equal(read(file), original);
  const { items } = await call("history");
  assert.equal(items.length, 1);
  await ok("restore", { id: items[0].id });
  assert.equal(read(file), "someone else");
  assert.equal((await call("history")).items.length, 0);
});

test("restore recreates a missing folder but not through a link", async (t) => {
  const { h, skill, call, find, ok } = await start(t, 43831);
  const file = skill(".claude/skills/a"),
    dir = path.dirname(file),
    original = read(file);
  const { id, version } = await find("a");
  await ok("delete", { id, version });
  assert.equal(fs.existsSync(dir), false);
  const [entry] = (await call("history")).items;
  fs.symlinkSync(h + "/elsewhere", dir);
  assert.ok((await call("restore", { id: entry.id })).error);
  assert.equal(fs.existsSync(h + "/elsewhere"), false);
  fs.unlinkSync(dir);
  await ok("restore", { id: entry.id });
  assert.equal(read(file), original);
});

test("failed changes leave no history or temporary files", async (t) => {
  const { h, skill, call, find } = await start(t, 43832);
  const dir = path.dirname(skill(".claude/skills/a"));
  const { id, version } = await find("a");
  fs.chmodSync(dir, 0o555);
  try {
    assert.ok((await call("save", { id, version, body: "x" })).error);
    assert.ok((await call("delete", { id, version })).error);
  } finally {
    fs.chmodSync(dir, 0o755);
  }
  assert.deepEqual(await call("history"), { items: [], damaged: 0 });
  assert.deepEqual(fs.readdirSync(h + "/.nervebay"), []);
  assert.deepEqual(fs.readdirSync(dir), ["SKILL.md"]);
});

test("damaged history records are skipped and kept on disk", async (t) => {
  const { h, skill, call, find, ok } = await start(t, 43833);
  const file = skill(".claude/skills/a"),
    original = read(file);
  const { id, version } = await find("a");
  await ok("save", { id, version, body: "mine" });
  fs.writeFileSync(h + "/.nervebay/empty.json", "");
  fs.writeFileSync(h + "/.nervebay/null.json", "null");
  const { items, damaged } = await call("history");
  assert.equal(damaged, 2);
  await ok("restore", { id: items[0].id });
  assert.equal(read(file), original);
  assert.ok(fs.existsSync(h + "/.nervebay/empty.json"));
});

test("cached skills are flagged and copies outlive the cache", async (t) => {
  const { h, skill, call, find, ok } = await start(t, 43834);
  const cache = ".claude/plugins/cache/shop/tool/1.0/skills/a";
  const source = skill(cache);
  fs.writeFileSync(path.dirname(source) + "/run.sh", "echo hi", {
    mode: 0o755,
  });
  skill(".claude/skills/b");
  assert.equal((await find("b")).cached, false);
  const { id, version, cached } = await find("a");
  assert.equal(cached, true);
  await ok("copy", { id, version, target: "OMP" });
  const dest = h + "/.omp/agent/skills/a";
  assert.equal(fs.lstatSync(dest).isSymbolicLink(), false);
  assert.ok(fs.statSync(dest + "/run.sh").mode & 0o100);
  fs.rmSync(h + "/.claude/plugins", { recursive: true });
  assert.ok(fs.existsSync(dest + "/SKILL.md"));
  const [entry] = (await call("history")).items;
  fs.writeFileSync(dest + "/notes.txt", "my work");
  assert.match((await call("restore", { id: entry.id })).error, /has changed/);
  assert.equal(read(dest + "/notes.txt"), "my work");
  fs.unlinkSync(dest + "/notes.txt");
  await ok("restore", { id: entry.id });
  assert.deepEqual(fs.readdirSync(h + "/.omp/agent/skills"), []);
});

test("copy refuses skills that point outside their folder", async (t) => {
  const { h, skill, call, find } = await start(t, 43835);
  const file = skill(".claude/skills/a");
  fs.symlinkSync("../../CLAUDE.md", path.dirname(file) + "/outside.md");
  const { id, version } = await find("a");
  assert.match(
    (await call("copy", { id, version, target: "OMP" })).error,
    /outside its folder/,
  );
  assert.deepEqual(fs.readdirSync(h + "/.omp/agent/skills"), []);
  assert.equal((await call("history")).items.length, 0);
});

test("deleting a skill removes and restores its whole folder", async (t) => {
  const { h, skill, call, find, ok } = await start(t, 43836);
  const dir = path.dirname(skill(".claude/skills/a"));
  fs.mkdirSync(dir + "/scripts");
  fs.writeFileSync(dir + "/scripts/run.sh", "echo hi", { mode: 0o755 });
  const { id, version } = await find("a");
  assert.equal((await call("read", { id })).folderFiles, 2);
  await ok("link", { id, version, target: "OMP" });
  await ok("save", { id, version, body: "---\nname: a\n---\nnew" });
  const { version: latest } = await call("read", { id });
  assert.equal((await ok("delete", { id, version: latest })).broken.length, 1);
  assert.equal(fs.existsSync(dir), false);
  const { items } = await call("history");
  const edit = items.find((b) => b.op === "save"),
    gone = items.find((b) => b.op === "delete");
  assert.match((await call("restore", { id: edit.id })).error, /deleted later/);
  fs.mkdirSync(dir);
  fs.writeFileSync(dir + "/mine.txt", "keep");
  assert.match(
    (await call("restore", { id: gone.id })).error,
    /Move or rename/,
  );
  assert.equal(read(dir + "/mine.txt"), "keep");
  fs.rmSync(dir, { recursive: true });
  assert.equal((await ok("restore", { id: gone.id })).broken.length, 0);
  assert.ok(fs.statSync(dir + "/scripts/run.sh").mode & 0o100);
  assert.ok(read(h + "/.omp/agent/skills/a/SKILL.md").endsWith("new"));
  await ok("restore", { id: edit.id });
  assert.ok(read(dir + "/SKILL.md").endsWith("original"));
});

test("projects and folders of skills only lose SKILL.md", async (t) => {
  const { h, skill, call, find, ok } = await start(t, 43837);
  const repo = path.dirname(skill(".claude/skills/repo")),
    pack = path.dirname(skill(".claude/skills/pack")),
    project = path.dirname(skill("dev/project"));
  fs.mkdirSync(repo + "/.git");
  skill(".claude/skills/pack/inner");
  fs.writeFileSync(project + "/app.js", "code");
  fs.symlinkSync(project, h + "/.claude/skills/project");
  for (const [name, left] of [
    ["repo", repo + "/.git"],
    ["pack", pack + "/inner/SKILL.md"],
    ["project", project + "/app.js"],
  ]) {
    const { id, version } = await find(name);
    assert.equal((await call("read", { id })).folderFiles, 0);
    await ok("delete", { id, version });
    assert.ok(fs.existsSync(left));
  }
});

test("scans follow skill links without wandering off", async (t) => {
  const { h, skill, call } = await start(t, 43838);
  const a = path.dirname(skill(".claude/skills/a"));
  skill("private/x/secret");
  fs.symlinkSync(h + "/private", a + "/inside");
  skill("dev/one");
  fs.symlinkSync(h + "/dev/one", h + "/.claude/skills/one");
  skill("repo/skills/writing/two");
  fs.symlinkSync(h + "/repo", h + "/.claude/skills/pack");
  skill("deep/1/2/3/4/5/far");
  fs.symlinkSync(h + "/deep", h + "/.claude/skills/deep");
  fs.symlinkSync(h, h + "/.claude/skills/home");
  const { files, warnings } = await call("scan");
  assert.deepEqual(files.map((f) => f.name).sort(), ["a", "one", "two"]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /home folder/);
});

test("saving and undoing return the same list as a fresh scan", async (t) => {
  const { h, skill, call, find, ok } = await start(t, 23840);
  const text = (name) => "---\nname: " + name + "\ndescription: y\n---\nnew";
  const file = skill(".claude/skills/a");
  // Codex is searched first, so an unnamed skill takes its name from this link.
  fs.mkdirSync(h + "/.codex/skills", { recursive: true });
  fs.symlinkSync(path.dirname(file), h + "/.codex/skills/linked");
  const plain = skill(".claude/skills/b");
  fs.mkdirSync(h + "/.claude/skills/hard");
  fs.linkSync(plain, h + "/.claude/skills/hard/SKILL.md");
  fs.mkdirSync(h + "/.claude/agents");
  fs.writeFileSync(h + "/.claude/agents/helper.md", "agent");
  fs.writeFileSync(h + "/.claude/CLAUDE.md", "rules");
  fs.symlinkSync(h + "/absent", h + "/.claude/skills/broken");
  fs.symlinkSync(h, h + "/.claude/skills/home");

  const same = async (op, args) => {
    const result = await ok(op, args);
    assert.deepEqual(result, await ok("scan"));
    return result;
  };
  const save = async (real, body) => {
    const source = real.replace(h, "~"),
      entry = (r) => r.files.find((f) => f.source === source),
      { id, version } = entry(await ok("scan")),
      saved = entry(await same("save", { id, version, body }));
    assert.notEqual(saved.version, version);
    return saved;
  };
  const undo = async (force) =>
    same("restore", { id: (await call("history")).items[0].id, force });

  assert.equal((await save(file, text("renamed"))).name, "renamed");
  assert.equal((await save(file, "no header")).name, "linked");
  assert.match(
    (await save(file, "---\nname: *missing\n---\n")).issue,
    /Invalid/,
  );
  assert.equal((await save(file, "---\nname: a\n---\n")).description, "");
  await save(plain, text("b2"));
  await save(h + "/.claude/skills/hard/SKILL.md", text("hard"));
  await save(h + "/.claude/agents/helper.md", text("still an agent"));
  await save(h + "/.claude/CLAUDE.md", "new rules");
  for (let i = 0; i < 5; i++) await undo();
  assert.equal((await find("linked")).issue, "Invalid YAML header");

  // The file changed, then went missing, before the undo.
  fs.writeFileSync(file, text("outside"));
  await ok("scan");
  await undo(true);
  fs.unlinkSync(file);
  await ok("scan");
  await undo();
  assert.ok(await find("outside"));

  // The file can't be read back after the undo.
  await save(file, text("locked"));
  const [entry] = (await call("history")).items;
  fs.writeFileSync(
    h + "/.nervebay/" + entry.id + ".json",
    JSON.stringify({ ...entry, mode: 0o100000 }),
  );
  await undo();
  fs.chmodSync(file, 0o644);

  // An unreadable History adds no warnings to the list.
  const skillB = (await ok("scan")).files.find((f) =>
    f.source.endsWith("/skills/b/SKILL.md"),
  );
  fs.chmodSync(h + "/.nervebay", 0o300);
  try {
    await call("history");
    await same("save", { ...skillB, body: text("last") });
  } finally {
    fs.chmodSync(h + "/.nervebay", 0o700);
  }

  // Adding a skill checks names against what was just saved.
  const { id, version } = await find("last"),
    other = await find("b");
  await ok("link", { id, version, target: "OMP" });
  const { files } = await ok("save", { ...other, body: text("last") }),
    saved = files.find((f) => f.id === other.id);
  assert.match(
    (await call("link", { ...saved, target: "OMP" })).error,
    /already has a skill with that name/,
  );
});
