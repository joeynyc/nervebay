import fs, { promises as disk } from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { randomUUID, createHash } from "node:crypto";
import { parse } from "yaml";
import { fileURLToPath } from "node:url";
const home = fs.realpathSync(os.homedir()),
  vault = path.join(home, ".nervebay"),
  port = Number(process.env.PORT || 42731);
const names = {
  codex: "Codex",
  claude: "Claude Code",
  hermes: "Hermes",
  agents: "Shared",
  gemini: "Gemini",
  omp: "OMP",
  pi: "Pi",
  openclaw: "OpenClaw",
  copilot: "Copilot",
  opencode: "OpenCode",
  commandcode: "Command Code",
  fx: "FX",
  zcode: "ZCode",
  qwen: "Qwen",
  cline: "Cline",
  factory: "Factory",
  // Cursor became Grok Build but kept its folder. The CLI has its own.
  cursor: "Grok Build",
  grok: "Grok Build CLI",
  antigravity: "Antigravity",
  devin: "Devin",
  goose: "Goose",
  "hub-global": "Hub Global",
};
const digest = (s) => createHash("sha256").update(s).digest("hex");
const short = (p) =>
  p.startsWith(home + "/") ? "~" + p.slice(home.length) : p;
const globals =
  /^(agents(\.override)?|claude(\.local)?|claw|openclaw|soul|heartbeat|memory|user|tools|identity|bootstrap|gemini|qwen|grok|copilot-instructions|instructions|context|kimi|goose|amp|cursor|rules|system)\.md$/i;
let files, warnings, targets, broken;
const destinations = {
  Codex: ".codex",
  "Claude Code": ".claude",
  Hermes: ".hermes",
  OMP: ".omp/agent",
  Pi: ".pi/agent",
  Gemini: ".gemini",
  OpenClaw: "clawd",
  Shared: ".agents",
  "Grok Build": ".cursor",
  Cline: ".cline",
  Copilot: ".copilot",
  OpenCode: ".config/opencode",
  Qwen: ".qwen",
  "Grok Build CLI": ".grok",
  Factory: ".factory",
  Goose: ".config/goose",
  Devin: ".config/devin",
};
function validDir(p) {
  try {
    return fs.realpathSync(p) === p && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}
// Plugin caches are managed by their app, which can replace or remove them.
const cached = (real) =>
  /\/plugins\/cache\/|\/local-agent-mode-sessions\//.test(real);
// Lists a skill folder so we can tell whether a copy was modified. Finder and
// Python leave files behind on their own, so those don't count as changes.
function treeHash(dir) {
  const rows = [];
  (function visit(folder) {
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      if ([".DS_Store", "__pycache__"].includes(e.name)) continue;
      const file = path.join(folder, e.name),
        rel = path.relative(dir, file);
      if (e.isDirectory()) {
        rows.push([rel, "dir"]);
        visit(file);
      } else if (e.isSymbolicLink())
        rows.push([rel, "link", fs.readlinkSync(file)]);
      else if (e.isFile())
        rows.push([rel, "file", digest(fs.readFileSync(file))]);
      else
        throw Error("This skill contains a special file and can't be copied");
    }
  })(dir);
  return digest(JSON.stringify(rows.sort((a, b) => (a[0] < b[0] ? -1 : 1))));
}
function checkLinksInside(src) {
  for (const e of fs.readdirSync(src, { recursive: true, withFileTypes: true }))
    if (e.isSymbolicLink()) {
      const to = fs.readlinkSync(path.join(e.parentPath, e.name)),
        full = path.resolve(e.parentPath, to);
      if (path.isAbsolute(to) || !full.startsWith(src + "/"))
        throw Error(
          "This skill points to files outside its folder, so it can't be copied. Link it instead.",
        );
    }
}
function addSkill(f, target, op) {
  const dir = path.join(home, destinations[target] || "", "skills");
  const src = path.dirname(f.real),
    name = path.basename(src);
  if (
    !Object.hasOwn(targets, target) ||
    !validDir(dir) ||
    !f.linkable ||
    !validDir(src) ||
    dir.startsWith(src + "/") ||
    dir === src
  )
    throw Error("Unsupported skill or destination");
  if (
    [...files.values()].some(
      (other) =>
        other.kind === "Skill" &&
        other.name.trim().toLowerCase() === f.name.trim().toLowerCase() &&
        other.paths.some((p) => p.app === target),
    )
  )
    throw Error("This source already has a skill with that name");
  const dest = path.join(dir, name);
  if (fs.lstatSync(dest, { throwIfNoEntry: false }))
    throw Error(target + ' already has a folder named "' + name + '"');
  const id = randomUUID(),
    entry = { id, op, real: dest, src, name: f.name, time: Date.now() };
  if (op === "link") {
    fs.symlinkSync(src, dest, "dir");
    try {
      saveRecord({ ...entry, ino: fs.lstatSync(dest).ino });
    } catch (e) {
      if (fs.readlinkSync(dest) === src) fs.unlinkSync(dest);
      throw e;
    }
    return scan();
  }
  checkLinksInside(src);
  // Copy beside the destination first, so a failure never leaves half a skill.
  const tmp = path.join(dir, ".nervebay-" + id);
  try {
    fs.cpSync(src, tmp, { recursive: true, verbatimSymlinks: true });
    saveRecord({ ...entry, tree: treeHash(tmp) });
    fs.renameSync(tmp, dest);
  } catch (e) {
    dropRecord(id);
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return scan();
}
function entries(p, list = () => fs.readdirSync(p, { withFileTypes: true })) {
  try {
    return list();
  } catch (e) {
    if (e.code !== "ENOENT") warnings.push(short(p) + " " + e.code);
    return [];
  }
}
// What scans read from each file and folder, reused while it is unchanged.
const memo = new Map();
let scans = 0,
  disks;
// Disks whose times show every change: ext4, Btrfs and XFS, or on a Mac the same
// kind as the startup disk. Network, shared and unknown disks are always re-read.
const localDisks =
  process.platform === "darwin"
    ? [fs.statfsSync("/").type]
    : [0xef53, 0x9123683e, 0x58465342];
function localDisk(real, dev) {
  if (!disks.has(dev))
    try {
      disks.set(dev, localDisks.includes(fs.statfsSync(real).type));
    } catch {
      disks.set(dev, false);
    }
  return disks.get(dev);
}
function reuse(kind, real, stat, read) {
  if (!localDisk(real, stat.dev)) return read();
  const key = kind + real;
  let hit = memo.get(key);
  if (
    !hit ||
    hit.ctimeNs !== stat.ctimeNs ||
    hit.mtimeNs !== stat.mtimeNs ||
    hit.size !== stat.size ||
    hit.ino !== stat.ino ||
    hit.dev !== stat.dev
  ) {
    const { size, mtimeNs, ctimeNs, ino, dev } = stat,
      settled = Date.now() - 60000;
    hit = { size, mtimeNs, ctimeNs, ino, dev, value: read() };
    // Recent files are read again: times can be coarse, and changes made through
    // mapped memory only show once the system has written them out.
    if (stat.mtimeMs >= settled || stat.ctimeMs >= settled) return hit.value;
    memo.set(key, hit);
  }
  hit.scan = scans;
  return hit.value;
}
// JSON makes a real copy. A slice would keep the whole file in memory.
const copy = (s) => JSON.parse(JSON.stringify(s));
// Reads what one file says, whichever path led to it.
function readEntry(real, stat, kind) {
  const body = fs.readFileSync(real, "utf8");
  let meta = {},
    issue = "";
  if (kind === "Skill") {
    const header = body.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m);
    if (!header || header.index !== 0)
      issue = "Missing or unclosed YAML header";
    else
      try {
        meta = parse(header[1], { logLevel: "silent" }) || {};
        if (typeof meta.name !== "string" || !meta.name.trim())
          issue = "Missing skill name";
        else if (
          typeof meta.description !== "string" ||
          !meta.description.trim()
        )
          issue = "Missing description";
      } catch {
        issue = "Invalid YAML header";
      }
  }
  return {
    real,
    id: digest(real),
    name: meta.name ? copy(String(meta.name)) : null,
    kind,
    paths: [],
    issue,
    linkable:
      kind === "Skill" &&
      /^skill\.md$/i.test(path.basename(real)) &&
      !["skills", "skills-cursor"].includes(
        path.basename(path.dirname(real)),
      ) &&
      !path.basename(path.dirname(real)).startsWith(".") &&
      real.startsWith(home + "/"),
    cached: cached(real),
    source: short(real),
    description: copy(String(meta.description || "")),
    size: stat.size,
    time: stat.mtimeMs,
    version: digest(body),
  };
}
// Without a name of its own, a skill is named after the folder in the first path
// that led to it.
function withPaths(entry, paths) {
  const p = paths[0].path;
  return {
    ...entry,
    name:
      entry.name ?? path.basename(entry.kind === "Skill" ? path.dirname(p) : p),
    paths,
  };
}
// The last complete scan, or null if it failed.
let last;
function listing() {
  return {
    ...last,
    files: [...last.files.values()].map(({ real, ...f }) => f),
  };
}
// Editing a file changes only its own entry, so the rest of the list is reused.
// Anything unexpected gets a full scan.
function refresh(real) {
  const f = last?.files.get(digest(real));
  try {
    const stat = f && fs.realpathSync(real) === real && fs.statSync(real);
    if (stat && stat.isFile()) {
      files.set(f.id, withPaths(readEntry(real, stat, f.kind), f.paths));
      return listing();
    }
  } catch {}
  return scan();
}
// The newest list is kept on disk, only to be shown at the next launch while the
// first scan runs. The first line rejects a damaged file, another home folder or
// another version of this format.
const lastList = path.join(vault, "last-list"),
  mark = (list) => digest("2 " + home + "\n" + list);
let kept, unsaved;
function readLast() {
  try {
    const text = fs.readFileSync(lastList, "utf8"),
      list = text.slice(65);
    if (text.slice(0, 64) === mark(list)) {
      kept = text.slice(0, 64);
      return list;
    }
  } catch {}
  return "null";
}
// Waits a second, so a burst of changes writes once and never delays a response.
function keepLast(list) {
  const waiting = unsaved !== undefined;
  unsaved = list;
  if (waiting) return;
  setTimeout(async () => {
    const list = unsaved,
      id = mark(list),
      tmp = lastList + "." + randomUUID();
    try {
      if (id !== kept) {
        await disk.mkdir(vault, { recursive: true, mode: 0o700 });
        await disk.writeFile(tmp, id + "\n" + list, { mode: 0o600 });
        await disk.rename(tmp, lastList);
        kept = id;
        // Clear what a killed server left, but not another one's current write.
        for (const name of await disk.readdir(vault)) {
          const old = path.join(vault, name);
          if (
            name.startsWith("last-list.") &&
            (await disk.stat(old)).mtimeMs < Date.now() - 60000
          )
            await disk.rm(old);
        }
      }
    } catch {
      // Without it the next launch only waits for its scan.
      await disk.rm(tmp, { force: true }).catch(() => {});
    }
    const newer = unsaved;
    unsaved = undefined;
    if (newer !== list) keepLast(newer);
  }, 1000);
}
const skipped = new Set([
  ".git",
  ".staging",
  ".archive",
  ".curator_backups",
  "node_modules",
  ".venv",
  "__pycache__",
  ".trash",
  ".cache",
]);
function scan() {
  scans++;
  disks = new Map();
  const found = new Map();
  last = null;
  files = new Map();
  warnings = [];
  broken = [];
  targets = Object.fromEntries(
    Object.entries(destinations)
      .map(([app, folder]) => [app, path.join(home, folder, "skills")])
      .filter(([, dir]) => validDir(dir))
      .map(([app, dir]) => [app, short(dir)]),
  );
  // Callers pass `real` only when they already know where p leads.
  function add(p, app, kind, real) {
    try {
      real ??= fs.realpathSync(p);
      const alias = { app, path: short(p) };
      let f = found.get(real);
      if (f) {
        if (!f.paths.some((a) => a.path === alias.path)) f.paths.push(alias);
        return;
      }
      const stat = fs.statSync(real, { bigint: true });
      if (!stat.isFile()) return;
      if (!/\.md$/i.test(real)) {
        warnings.push(short(p) + " points outside Markdown");
        return;
      }
      const entry = reuse(kind, real, stat, () =>
        readEntry(real, fs.statSync(real), kind),
      );
      f = withPaths(entry, [alias]);
      found.set(real, f);
      files.set(f.id, f);
    } catch (e) {
      warnings.push(short(p) + " " + e.code);
    }
  }
  // Many apps can link to one skill, so links and folders are looked up once per
  // scan. Only targets with no more links or inner ".."s on the way are shared.
  // Returns undefined for the rest, which are followed one by one.
  const followed = new Map(),
    lists = new Map();
  function follow(e) {
    try {
      if (e.to === undefined) {
        // Kept with the folder's listing: replacing a link changes the folder.
        const to = fs.readlinkSync(e.real),
          plain = path.normalize(to) === to && !to.endsWith("/");
        e.to = plain && path.resolve(path.dirname(e.real), to);
      }
      if (e.to && !followed.has(e.to)) {
        followed.set(e.to);
        const stat = fs.statSync(e.to);
        if (fs.realpathSync(e.to) === e.to) followed.set(e.to, stat);
      }
    } catch {}
    return followed.get(e.to);
  }
  // Follows linked skill folders, but keeps to skills: links inside a skill are
  // ignored, and a linked folder is only searched a few levels deep.
  // `at` equals `real` when p surely leads there, so its list can be shared.
  function walk(
    p,
    app,
    mode,
    seen = new Set(),
    depth = Infinity,
    real,
    at = p,
  ) {
    let stat, list;
    try {
      real ??= fs.realpathSync(p);
      list = at === real && lists.get(real);
      if (!list) stat = fs.statSync(p, { bigint: true });
    } catch {
      return;
    }
    if (seen.has(real)) return;
    if ((home + "/").startsWith(real === "/" ? real : real + "/")) {
      warnings.push(short(p) + " points to your home folder and was skipped");
      return;
    }
    if (!list)
      list = entries(p, () => {
        const read = reuse("Folder", real, stat, () =>
          fs
            .readdirSync(p, { withFileTypes: true })
            .filter(
              (e) =>
                !skipped.has(e.name) &&
                (e.isDirectory() ||
                  e.isSymbolicLink() ||
                  /\.md$/i.test(e.name)),
            )
            .map((e) => ({
              name: e.name,
              real: real + "/" + e.name,
              link: e.isSymbolicLink(),
              dir: e.isDirectory(),
            })),
        );
        if (at === real && mode === "skill") lists.set(real, read);
        return read;
      });
    if (!list.length) return;
    const next = new Set([...seen, real]),
      insideSkill =
        mode === "skill" && list.some((e) => /^skill\.md$/i.test(e.name));
    for (const e of list) {
      const file = p === real ? e.real : p + "/" + e.name;
      let linked = mode === "skill" && e.link && at === real && follow(e);
      const inner = linked ? e.to : e.link ? undefined : e.real;
      if (mode === "skill" && e.link && !linked) {
        try {
          linked = fs.statSync(file);
        } catch (err) {
          if (["ENOENT", "ELOOP"].includes(err.code))
            broken.push({
              app,
              path: short(file),
              target: fs.readlinkSync(file),
            });
          else warnings.push(short(file) + " " + err.code);
          continue;
        }
      }
      if (mode === "skill" && /^skill\.md$/i.test(e.name))
        add(file, app, "Skill", inner);
      else if (mode === "agent" && /\.md$/i.test(e.name))
        add(file, app, "Agent", inner);
      else if (e.dir) {
        if (depth > 0)
          walk(
            file,
            app,
            mode === "plugin" && e.name === "skills" ? "skill" : mode,
            next,
            depth - 1,
            inner,
            at === real ? inner : file,
          );
      } else if (linked && linked.isDirectory() && !insideSkill && depth > 0)
        walk(file, app, mode, next, Math.min(depth - 1, 3), inner, inner);
    }
  }
  function root(p, app) {
    const list = entries(p);
    for (const e of list)
      if (globals.test(e.name)) add(path.join(p, e.name), app, "Global");
    if (p === home) return;
    for (const e of list) {
      const dir = path.join(p, e.name);
      if (e.name === "skills" || e.name === "skills-cursor")
        walk(dir, app, "skill");
      if (
        e.name === "agents" &&
        ["Shared", "Claude Code", "OpenCode", "Codex"].includes(app)
      )
        walk(dir, app, "agent");
      if (e.name === "plugins" && app === "Hermes") walk(dir, app, "plugin");
      if (e.name === "plugins" && ["Claude Code", "Codex"].includes(app))
        walk(path.join(dir, "cache"), app, "plugin");
    }
  }
  root(home, "Home");
  const bases = [
    ".codex",
    ".claude",
    ".hermes",
    ".hermes/memories",
    ".agents",
    ".gemini",
    ".omp/agent",
    ".pi/agent",
    "clawd",
    "clawd-dev",
    ".openclaw/workspace",
    ".grok/bundled",
    ".grok/memory",
    ".qwen/memories",
    ".gemini/config",
    ".gemini/antigravity",
    ".gemini/antigravity-ide",
    ".gemini/antigravity/builtin",
    ".gemini/antigravity-cli/builtin",
  ];
  for (const base of ["", ".config"])
    for (const e of entries(path.join(home, base))) {
      if (
        (!base && !e.name.startsWith(".")) ||
        !e.isDirectory() ||
        [".Trash", ".nervebay", ".ssh", ".gnupg", ".cache"].includes(e.name)
      )
        continue;
      const dir = path.join(base, e.name);
      if (
        names[e.name.replace(/^\./, "")] ||
        fs.existsSync(path.join(home, dir, "skills")) ||
        ["AGENTS.md", "CLAUDE.md", "CLAW.md"].some((f) =>
          fs.existsSync(path.join(home, dir, f)),
        )
      )
        bases.push(dir);
    }
  for (const base of ["clawd-agents", ".hermes/profiles", ".openclaw"])
    for (const e of entries(path.join(home, base)))
      if (
        e.isDirectory() &&
        (base !== ".openclaw" || e.name.startsWith("workspace-"))
      )
        bases.push(path.join(base, e.name));
  for (const b of new Set(bases)) {
    const k = b.includes("antigravity")
      ? "antigravity"
      : b.startsWith("clawd")
        ? "openclaw"
        : b
            .replace(/^\.config\//, "")
            .replace(/^\./, "")
            .split("/")[0];
    root(path.join(home, b), names[k] || k);
  }
  const desktop = path.join(
    home,
    "Library/Application Support/Claude/local-agent-mode-sessions",
  );
  for (const a of entries(desktop).filter((e) => e.isDirectory()))
    for (const b of entries(path.join(desktop, a.name)).filter((e) =>
      e.isDirectory(),
    )) {
      const org = path.join(desktop, a.name, b.name);
      for (const sub of ["rpm", "cowork_plugins"])
        walk(path.join(org, sub), "Claude Desktop", "plugin");
    }
  root(path.join(home, ".local/share/muse"), "Muse");
  const prime = path.join(home, ".local/share/prime-agent/bin/prime-agent");
  if (fs.existsSync(prime))
    root(path.dirname(fs.realpathSync(prime)), "Prime Agent");
  for (const [key, hit] of memo) if (hit.scan !== scans) memo.delete(key);
  // Reading History can add to warnings, so keep what this scan found.
  last = { targets, broken, files, warnings: [...warnings] };
  return listing();
}
// History lives in the vault. Each change has an <id>.json record, and edits and
// deletions also keep the original bytes in a file named <id>.
function validRecord(b, id) {
  return (
    b?.id === id &&
    typeof b.name === "string" &&
    typeof b.time === "number" &&
    typeof b.real === "string" &&
    path.isAbsolute(b.real) &&
    (b.op === "link" ||
      b.op === "copy" ||
      (["save", "delete"].includes(b.op) &&
        typeof b.mode === "number" &&
        fs.existsSync(path.join(vault, id))))
  );
}
function history() {
  const items = [];
  let damaged = 0;
  for (const e of entries(vault)) {
    if (!e.name.endsWith(".json")) continue;
    try {
      const b = JSON.parse(fs.readFileSync(path.join(vault, e.name), "utf8"));
      if (!validRecord(b, e.name.slice(0, -5))) throw Error("Damaged record");
      items.push(b);
    } catch {
      damaged++;
    }
  }
  return { items: items.sort((a, b) => b.time - a.time), damaged };
}
function write(real, body, mode) {
  const tmp = real + "." + randomUUID();
  try {
    fs.writeFileSync(tmp, body, { flag: "wx", mode: mode & 0o777 });
    fs.renameSync(tmp, real);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
function saveRecord(entry, original) {
  fs.mkdirSync(vault, { recursive: true, mode: 0o700 });
  if (original !== undefined)
    write(path.join(vault, entry.id), original, 0o600);
  write(path.join(vault, entry.id + ".json"), JSON.stringify(entry), 0o600);
}
function dropRecord(id) {
  fs.rmSync(path.join(vault, id + ".json"), { force: true });
  fs.rmSync(path.join(vault, id), { force: true });
}
// Backs up the original, then makes the change. If the change fails, the backup
// goes too, so History only lists things that happened.
function withBackup(entry, original, change) {
  const id = randomUUID();
  try {
    saveRecord({ id, time: Date.now(), ...entry }, original);
    change();
  } catch (e) {
    dropRecord(id);
    throw e;
  }
}
// The folder to remove along with a skill, or null when only SKILL.md should go:
// folders outside a skills directory, Git projects and folders of more skills.
function skillFolder(f) {
  const dir = path.dirname(f.real);
  return f.linkable &&
    /\/skills(-cursor)?\//.test(dir) &&
    validDir(dir) &&
    !fs.existsSync(path.join(dir, ".git")) &&
    ![...files.values()].some(
      (o) => o !== f && o.kind === "Skill" && o.real.startsWith(dir + "/"),
    )
    ? dir
    : null;
}
function countFiles(dir) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory() && e.name !== ".DS_Store").length;
}
// Recreates a missing folder, but never through a symbolic link.
function ensureFolder(dir) {
  let found = dir;
  while (!fs.lstatSync(found, { throwIfNoEntry: false }))
    found = path.dirname(found);
  if (!validDir(found)) throw Error("The original folder has moved");
  fs.mkdirSync(dir, { recursive: true });
}
function restore(id, force) {
  const { items } = history(),
    b = items.find((x) => x.id === id);
  if (!b) throw Error("This change is no longer in History");
  if (b.op === "link" || b.op === "copy") {
    if (!validDir(path.dirname(b.real)))
      throw Error("Original folder unavailable");
    if (b.op === "link") {
      if (
        fs.lstatSync(b.real).ino !== b.ino ||
        fs.readlinkSync(b.real) !== b.src
      )
        throw Error("The link has changed");
      fs.unlinkSync(b.real);
    } else {
      if (!validDir(b.real) || treeHash(b.real) !== b.tree)
        throw Error(
          "This copy has changed since it was added. Undo newer edits first, or remove " +
            short(b.real) +
            " yourself.",
        );
      fs.rmSync(b.real, { recursive: true });
    }
    dropRecord(id);
    return scan();
  }
  if (b.folder) {
    if (fs.lstatSync(b.real, { throwIfNoEntry: false }))
      throw Error(
        "Something else now exists at " +
          short(b.real) +
          ". Move or rename it, then try again.",
      );
    ensureFolder(path.dirname(b.real));
    fs.renameSync(path.join(vault, id), b.real);
    dropRecord(id);
    return scan();
  }
  if (
    items.some(
      (x) => x.folder && x.time >= b.time && b.real.startsWith(x.real + "/"),
    )
  )
    throw Error(
      "This skill was deleted later. Restore the deleted skill first.",
    );
  const original = fs.readFileSync(path.join(vault, id)),
    stat = fs.lstatSync(b.real, { throwIfNoEntry: false });
  if (stat && !stat.isFile())
    throw Error("Something else now exists at " + short(b.real));
  ensureFolder(path.dirname(b.real));
  const current = stat && fs.readFileSync(b.real);
  const put = () => {
    write(b.real, original, b.mode);
    fs.chmodSync(b.real, b.mode & 0o777);
  };
  if (!stat || current.equals(original) || digest(current) === b.after) put();
  else if (force)
    withBackup(
      {
        op: "save",
        mode: stat.mode,
        real: b.real,
        name: b.name,
        after: digest(original),
      },
      current,
      put,
    );
  else
    throw Object.assign(Error("This file has changed since then."), {
      conflict: true,
    });
  dropRecord(id);
  return stat ? refresh(b.real) : scan();
}
function action({ op, id, version, body, target, force }) {
  if (op === "scan") return scan();
  if (op === "history") return history();
  if (op === "restore") return restore(id, force === true);
  // The page may be showing the last list, which is never used to change files.
  if (!last) scan();
  const f = files.get(id);
  if (!f || !fs.existsSync(f.real) || fs.realpathSync(f.real) !== f.real)
    throw Error("This file can't be found. It may have been moved or deleted.");
  const old = fs.readFileSync(f.real),
    hash = digest(old);
  if (op === "read") {
    const folder = skillFolder(f);
    return {
      body: old.toString(),
      version: hash,
      folderFiles: folder ? countFiles(folder) : 0,
    };
  }
  if (["link", "copy"].includes(op) && hash === version)
    return addSkill(f, target, op);
  if (hash !== version || !["save", "delete"].includes(op))
    throw Error("File changed on disk. Reopen it before continuing.");
  if (op === "save" && !Buffer.from(old.toString()).equals(old))
    throw Error("Only UTF-8 files can be edited");
  if (op === "save" && typeof body !== "string") throw Error("Missing text");
  const mode = fs.statSync(f.real).mode,
    folder = op === "delete" && skillFolder(f);
  if (folder) {
    // Moving the folder into the vault is both the deletion and the backup.
    const id = randomUUID();
    try {
      saveRecord({
        id,
        op,
        folder: true,
        mode,
        real: folder,
        name: f.name,
        time: Date.now(),
      });
      fs.renameSync(folder, path.join(vault, id));
    } catch (e) {
      dropRecord(id);
      throw e;
    }
    return scan();
  }
  withBackup(
    {
      op,
      mode,
      real: f.real,
      name: f.name,
      after: op === "save" ? digest(body) : null,
    },
    old,
    () => (op === "delete" ? fs.unlinkSync(f.real) : write(f.real, body, mode)),
  );
  return op === "save" ? refresh(f.real) : scan();
}
const host = "127.0.0.1:" + port;
http
  .createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    try {
      if (req.headers.host !== host) throw Error("Invalid host");
      if (req.url === "/api") {
        if (
          req.method !== "POST" ||
          req.headers.origin !== "http://" + host ||
          req.headers["x-orbit"] !== "1"
        )
          throw Error("Local requests only");
        let data = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          data += chunk;
          if (data.length > 16000000) throw Error("Request too large");
        }
        res.setHeader("Content-Type", "application/json");
        const input = JSON.parse(data);
        if (input.op === "last") {
          res.end(readLast());
          return;
        }
        const result = action(input),
          text = JSON.stringify(result);
        res.end(text);
        if (result.files) keepLast(text);
        return;
      }
      const url = req.url === "/" ? "/index.html" : req.url;
      if (!/^\/[\w./-]+$/.test(url) || url.includes(".."))
        throw Error("Unknown path");
      res.setHeader(
        "Content-Type",
        {
          html: "text/html",
          js: "text/javascript",
          css: "text/css",
          svg: "image/svg+xml",
          woff2: "font/woff2",
        }[url.split(".").pop()] || "application/octet-stream",
      );
      res.end(
        fs.readFileSync(
          fileURLToPath(new URL("./dist" + url, import.meta.url)),
        ),
      );
    } catch (e) {
      // Disk errors have a code. One can leave a change half done, so the next
      // save can't reuse the last scan. A plain refusal changed nothing.
      if (e.code) last = null;
      res.statusCode = 400;
      res.end(JSON.stringify({ error: e.message, conflict: e.conflict }));
    }
  })
  .listen(port, "127.0.0.1", () => console.log("http://" + host));
