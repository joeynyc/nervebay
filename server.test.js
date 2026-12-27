import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { diffLines } from "diff";
import { lineDiff } from "./linediff.js";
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
async function start(
  t,
  port,
  setup = "",
  h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nervebay-"))),
) {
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
  const child = spawn(
    process.execPath,
    [
      "--import",
      "data:text/javascript," + encodeURIComponent(setup),
      "server.js",
    ],
    {
      env: { ...process.env, HOME: h, PORT: String(port) },
    },
  );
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
  return { h, skill, call, find, ok, child };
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
  assert.deepEqual(
    fs.readdirSync(h + "/.nervebay").filter((f) => f !== "last-list"),
    [],
  );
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

test("the last list is shown at launch but never trusted", async (t) => {
  const one = await start(t, 22001);
  const { h, skill } = one,
    saved = h + "/.nervebay/last-list";
  const text = (name) =>
    "---\nname: " + name + "\ndescription: x\n---\nPrivate text";
  for (const name of ["edited", "gone", "pack"])
    skill(".claude/skills/" + name, text(name));
  assert.equal(await one.call("last"), null);
  assert.ok(!fs.existsSync(h + "/.nervebay"));
  const before = await one.call("scan");
  while (!fs.existsSync(saved)) await new Promise((r) => setTimeout(r, 50));
  assert.equal(fs.statSync(saved).mode & 0o777, 0o600);
  assert.ok(!read(saved).includes("Private text"));
  assert.deepEqual(await one.call("history"), { items: [], damaged: 0 });
  one.child.kill();
  await once(one.child, "exit");

  // Changes made while NerveBay was closed.
  const edited = skill(".claude/skills/edited", text("changed"));
  fs.rmSync(h + "/.claude/skills/gone", { recursive: true });
  const inner = skill(".claude/skills/pack/inner");
  const old = (name) => before.files.find((f) => f.name === name);
  const args = (name) => ({ id: old(name).id, version: old(name).version });
  const two = await start(t, 22002, "", h);
  assert.deepEqual(await two.call("last"), before);
  // No scan was asked for, so these must not rely on the last list.
  await two.ok("delete", args("pack"));
  assert.ok(fs.existsSync(inner));
  const save = await two.call("save", { ...args("edited"), body: "mine" });
  assert.match(save.error, /changed on disk/);
  assert.equal(read(edited), text("changed"));
  assert.match((await two.call("read", args("gone"))).error, /can't be found/);
  while (!read(saved).includes("inner"))
    await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(await two.call("last"), await two.call("scan"));

  // Anything unexpected on disk counts as no list.
  const good = read(saved);
  for (const bad of [
    "",
    good.slice(0, 40),
    good.slice(0, -10),
    good.replace("inner", "other"),
    good.slice(65),
    "null",
  ]) {
    fs.writeFileSync(saved, bad);
    assert.equal(await two.call("last"), null);
  }
  fs.rmSync(saved);
  fs.mkdirSync(saved);
  assert.equal(await two.call("last"), null);
  fs.rmdirSync(saved);
  fs.writeFileSync(saved, good);
  assert.ok(await two.call("last"));
  const other = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "nervebay-")),
  );
  fs.mkdirSync(other + "/.nervebay");
  fs.writeFileSync(other + "/.nervebay/last-list", good);
  assert.equal(await (await start(t, 22003, "", other)).call("last"), null);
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

// Files are only remembered some time after they change. A later clock lets them
// be remembered at once.
const later = `import fs from "node:fs";
  const now = Date.now;
  Date.now = () => now() + 100000;
  fs.statfsSync = () => ({ type: 0xef53 });`;

test("rescans notice every outside change", async (t) => {
  const { h, skill, call } = await start(t, 23841, later);
  const text = (name, word) =>
    "---\nname: " + name + "\ndescription: " + word + "\n---\n";
  const edited = skill(".claude/skills/edited", text("edited", "old")),
    replaced = skill(".claude/skills/replaced", text("replaced", "old")),
    locked = path.dirname(skill(".claude/skills/pack/locked")),
    unnamed = path.dirname(skill(".claude/skills/unnamed", "no header"));
  skill(".agents/agents/both", "---\nname: Both\n---\n");
  skill("dev/one");
  skill("dev/two");
  const link = h + "/.claude/skills/link",
    both = h + "/.claude/skills/both";
  fs.symlinkSync(h + "/dev/one", link);
  const scan = async () => {
    const { files, warnings } = await call("scan");
    return {
      warnings,
      names: files.map((f) => f.name).sort(),
      word: (name) => files.find((f) => f.name === name)?.description,
      kind: files.find((f) => f.source.includes("agents/both")).kind,
    };
  };
  await scan();
  const first = await scan();
  assert.deepEqual(first.names, [
    "SKILL.md",
    "edited",
    "locked",
    "one",
    "replaced",
    "unnamed",
  ]);
  assert.equal(first.kind, "Agent");

  // Same size and same modified time, written in place and swapped in.
  const { atime, mtime } = fs.statSync(edited);
  fs.writeFileSync(edited, text("edited", "new"));
  fs.utimesSync(edited, atime, mtime);
  const swap = replaced + ".tmp",
    before = fs.statSync(replaced);
  fs.writeFileSync(swap, text("replaced", "new"));
  fs.utimesSync(swap, before.atime, before.mtime);
  fs.renameSync(swap, replaced);
  fs.unlinkSync(link);
  fs.symlinkSync(h + "/dev/two", link);
  fs.renameSync(unnamed, unnamed + "2");
  // Reached as a skill first, the same file is read as a skill.
  fs.symlinkSync(h + "/.agents/agents/both", both);
  let now = await scan();
  assert.equal(now.word("edited"), "new");
  assert.equal(now.word("replaced"), "new");
  assert.deepEqual(now.names, [
    "Both",
    "edited",
    "locked",
    "replaced",
    "two",
    "unnamed2",
  ]);
  assert.equal(now.kind, "Skill");

  fs.unlinkSync(both);
  assert.equal((await scan()).kind, "Agent");
  fs.chmodSync(edited, 0);
  fs.chmodSync(locked, 0);
  try {
    for (let i = 0; i < 2; i++) {
      now = await scan();
      assert.deepEqual(now.warnings.sort(), [
        "~/.claude/skills/edited/SKILL.md EACCES",
        "~/.claude/skills/pack/locked EACCES",
      ]);
      assert.ok(!now.names.includes("edited"));
      assert.ok(!now.names.includes("locked"));
    }
  } finally {
    fs.chmodSync(edited, 0o644);
    fs.chmodSync(locked, 0o755);
  }
  now = await scan();
  assert.deepEqual(now.warnings, []);
  assert.equal(now.word("edited"), "new");
  assert.ok(now.names.includes("locked"));
  fs.rmSync(path.dirname(replaced), { recursive: true });
  assert.ok(!(await scan()).names.includes("replaced"));
});

// Macs number their disk types at startup, so any number will do for one.
for (const [platform, type, port] of [
  ["linux", 0xef53, 23843],
  ["darwin", 26, 23844],
])
  test(
    "rescans only trust local disks and settled files on " + platform,
    async (t) => {
      // Every file claims the same size and times. /nas is a network disk, and
      // /odd can't say what it is.
      const { h, skill, call } = await start(
        t,
        port,
        `import fs from "node:fs";
      Object.defineProperty(process, "platform", { value: "${platform}" });
      const { statSync, readFileSync } = fs;
      fs.statfsSync = (p) => {
        if (p.includes("/odd/")) throw Error("ENOSYS");
        return { type: p.includes("/nas/") ? 0x6969 : ${type} };
      };
      fs.statSync = (p, options) => {
        const stat = statSync(p, options);
        if (!options?.bigint) return stat;
        const at = BigInt(readFileSync(process.env.HOME + "/at", "utf8"));
        stat.mtimeMs = stat.ctimeMs = at;
        stat.mtimeNs = stat.ctimeNs = at * 1000000n;
        if (p.includes("/nas/")) stat.dev = -1n;
        if (p.includes("/odd/")) stat.dev = -2n;
        return stat;
      };`,
      );
      const text = (word) => "---\nname: a\ndescription: " + word + "\n---\n",
        dirs = [".claude/skills/local", "nas/skills/a", "odd/skills/a"],
        skills = dirs.map((dir) => skill(dir, text("one")));
      for (const disk of ["nas", "odd"])
        fs.symlinkSync(
          h + "/" + disk + "/skills",
          h + "/.claude/skills/" + disk,
        );
      const edit = async (word) => {
        for (const file of skills) fs.writeFileSync(file, text(word));
        const { files } = await call("scan");
        return dirs.map(
          (dir) => files.find((f) => f.source.includes(dir)).description,
        );
      };
      const at = (ms) => fs.writeFileSync(h + "/at", String(Date.now() + ms));
      at(-3600000);
      assert.deepEqual(await edit("one"), ["one", "one", "one"]);
      // The local file shows its old text because nothing says that it changed.
      assert.deepEqual(await edit("two"), ["one", "two", "two"]);
      for (const ms of [-30000, 3600000]) {
        at(ms);
        assert.deepEqual(await edit("one"), ["one", "one", "one"]);
        assert.deepEqual(await edit("two"), ["two", "two", "two"]);
      }
    },
  );

test("rescans notice saves, undos and outside edits in any order", async (t) => {
  const { skill, call, find, ok } = await start(t, 23842, later);
  const text = (word) => "---\nname: a\ndescription: " + word + "\n---\n";
  const file = skill(".claude/skills/a", text("one"));
  const outside = (word) => {
    const { atime, mtime } = fs.statSync(file);
    fs.writeFileSync(file, text(word));
    fs.utimesSync(file, atime, mtime);
  };
  const save = async (word) => {
    const { id } = await find("a"),
      { version } = await call("read", { id });
    return ok("save", { id, version, body: text(word) });
  };
  const shows = async (word) => {
    for (let i = 0; i < 2; i++)
      assert.equal((await find("a")).description, word);
  };
  await shows("one");
  assert.equal((await save("two")).files[0].description, "two");
  await shows("two");
  outside("six");
  await shows("six");
  await save("ten");
  outside("old");
  await shows("old");
  const [last, first] = (await call("history")).items;
  await ok("restore", { id: last.id, force: true });
  await shows("six");
  outside("two");
  await shows("two");
  await ok("restore", { id: first.id });
  await shows("one");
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

test("a save after an undo that failed halfway lists what is on disk", async (t) => {
  const { h, skill, call, ok } = await start(t, 23848);
  skill(".claude/skills/a");
  skill(".claude/skills/b");
  for (const op of ["link", "copy"]) {
    const { files } = await ok("scan"),
      a = files.find((f) => f.name === "a"),
      b = files.find((f) => f.name === "b");
    await ok(op, { id: a.id, version: a.version, target: "OMP" });
    const [entry] = (await call("history")).items;
    // The skill can be removed from OMP, but its record can't be dropped.
    fs.chmodSync(h + "/.nervebay", 0o500);
    try {
      assert.ok((await call("restore", { id: entry.id })).error);
    } finally {
      fs.chmodSync(h + "/.nervebay", 0o700);
    }
    assert.equal(fs.existsSync(h + "/.omp/agent/skills/a"), false);
    const body = "---\nname: b\ndescription: " + op + "\n---\n",
      saved = await ok("save", { id: b.id, version: b.version, body });
    assert.deepEqual(saved, await ok("scan"));
  }
});

// Checks that a diff gives back both files, and returns its number of changes.
function checkDiff(parts, before, after) {
  const text = (skip) =>
    parts
      .filter((p) => !p[skip])
      .map((p) => p.value)
      .join("");
  assert.equal(text("added"), before);
  assert.equal(text("removed"), after);
  let changes = 0;
  for (const p of parts) {
    assert.equal(p.value.match(/[^\n]*\n|[^\n]+$/g).length, p.count);
    if (p.added || p.removed) changes += p.count;
  }
  return changes;
}

test("a skill linked from many apps follows every change to its links", async (t) => {
  const apps = [".claude", ".codex", ".cursor", ".gemini", ".qwen"];
  // Once with files remembered at once, once with the real clock.
  for (const [port, setup] of [
    [23845, later],
    [23846, ""],
  ]) {
    const { h, skill, call } = await start(t, port, setup);
    for (const name of ["one", "two", "x", "deep/in/x"])
      skill("dev/" + name, "no header");
    fs.symlinkSync("deep/in", h + "/dev/hop");
    for (const app of apps)
      fs.mkdirSync(h + "/" + app + "/skills", { recursive: true });
    const link = (app, target, name = "it") => {
      const at = h + "/" + app + "/skills/" + name;
      fs.rmSync(at, { force: true });
      fs.symlinkSync(target, at);
    };
    // Which real file each app's path leads to.
    const scan = async () => {
      const { files, broken, warnings } = await call("scan");
      return {
        broken,
        warnings,
        paths: Object.fromEntries(
          files.flatMap((f) => f.paths.map((p) => [p.path, f.source])),
        ),
      };
    };
    const at = (app, name = "it") => "~/" + app + "/skills/" + name;

    for (const [i, app] of apps.entries())
      link(app, i % 2 ? h + "/dev/one" : "../../dev/one");
    for (let i = 0; i < 2; i++)
      assert.deepEqual(
        (await scan()).paths,
        Object.fromEntries(
          apps.map((app) => [at(app) + "/SKILL.md", "~/dev/one/SKILL.md"]),
        ),
      );

    // Moved and moved back faster than files are remembered.
    for (const name of ["two", "one", "two"]) {
      link(".codex", "../../dev/" + name);
      const { paths } = await scan();
      assert.equal(paths[at(".codex") + "/SKILL.md"], `~/dev/${name}/SKILL.md`);
      assert.equal(paths[at(".claude") + "/SKILL.md"], "~/dev/one/SKILL.md");
    }

    // The links stay the same, but what they lead to is gone, then a link.
    fs.renameSync(h + "/dev/one", h + "/dev/old");
    let now = await scan();
    assert.deepEqual(
      now.broken.map((b) => b.path).sort(),
      apps.filter((app) => app !== ".codex").map((app) => at(app)),
    );
    assert.equal(now.broken[0].target, "../../dev/one");
    fs.symlinkSync("two", h + "/dev/one");
    now = await scan();
    assert.deepEqual(now.broken, []);
    for (const app of apps)
      assert.equal(now.paths[at(app) + "/SKILL.md"], "~/dev/two/SKILL.md");

    // "hop/.." is dev/deep on disk, not dev, so it does not lead to dev/x.
    link(".qwen", "../../dev/hop/../x", "up");
    link(".qwen", "../../dev/hop", "chain");
    link(".cursor", ".", "loop");
    link(".cursor", "loop2", "loop2");
    await scan();
    skill("dev/deep/in/y", "no header");
    now = await scan();
    for (const name of ["x", "y"])
      assert.equal(
        now.paths[`${at(".qwen", "chain")}/${name}/SKILL.md`],
        `~/dev/deep/in/${name}/SKILL.md`,
      );
    assert.deepEqual(now.broken.map((b) => b.path).sort(), [
      at(".cursor", "loop2"),
      at(".qwen", "up"),
    ]);
    assert.equal(Object.keys(now.paths).length, apps.length + 2);
  }
});

test("comparing files gives back both files with the fewest changes", () => {
  let seed = 1;
  const random = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >>> 8) % n;
  };
  // Mixes repeated, blank and unique lines with every kind of line ending.
  const file = (size, words) => {
    let s = "";
    for (let i = 0; i < size; i++)
      s +=
        ["", "w" + random(words), "w" + random(words), "u" + random(1e6)][
          random(4)
        ] + ["\n", "\n", "\r\n", "\r"][random(4)];
    return random(2) ? s : s + "end";
  };
  const pairs = [
    ["", ""],
    ["same\r\n", "same\r\n"],
    ["a\n", "a"],
    ["a\r\n", "a\n"],
    ["a\rb\n", "a\nb\n"],
  ];
  const long = file(200, 20);
  pairs.push(["", long], [long, ""], [long, long.replaceAll("\r\n", "\n")]);
  for (let i = 0; i < 300; i++) {
    const words = 1 + random(60);
    pairs.push([file(random(200), words), file(random(200), words)]);
  }
  for (const [before, after] of pairs)
    assert.equal(
      checkDiff(lineDiff(before, after, {}), before, after),
      checkDiff(diffLines(before, after), before, after),
    );
});

test("a rewritten 3,000-line file can still be compared", () => {
  const file = (word) =>
    Array.from({ length: 3000 }, (_, i) =>
      i % 10 ? `${word} ${i}\n` : "\n",
    ).join("");
  const before = file("old"),
    after = file("new");
  const parts = lineDiff(before, after, { maxEditLength: 5000 });
  assert.ok(parts);
  assert.equal(checkDiff(parts, before, after), 5400);
});

test("comparing still gives up when shared lines need too many moves", () => {
  const lines = Array.from({ length: 200 }, (_, i) => i + "\n");
  assert.equal(
    lineDiff(lines.join(""), lines.toReversed().join(""), {
      maxEditLength: 100,
    }),
    undefined,
  );
});
