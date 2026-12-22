import fs from "node:fs";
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
  cursor: "Cursor",
  grok: "Grok",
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
  Cursor: ".cursor",
  Cline: ".cline",
  Copilot: ".copilot",
  OpenCode: ".config/opencode",
  Qwen: ".qwen",
  Grok: ".grok",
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
function linkSkill(f, target) {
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
  const id = randomUUID();
  fs.mkdirSync(vault, { recursive: true, mode: 0o700 });
  fs.symlinkSync(src, dest, "dir");
  try {
    fs.writeFileSync(
      path.join(vault, id + ".json"),
      JSON.stringify({
        id,
        op: "link",
        real: dest,
        src,
        name: f.name,
        time: Date.now(),
        ino: fs.lstatSync(dest).ino,
      }),
      { mode: 0o600, flag: "wx" },
    );
  } catch (e) {
    if (fs.readlinkSync(dest) === src) fs.unlinkSync(dest);
    throw e;
  }
  return scan();
}
function entries(p) {
  try {
    return fs.readdirSync(p, { withFileTypes: true });
  } catch (e) {
    if (e.code !== "ENOENT") warnings.push(short(p) + " " + e.code);
    return [];
  }
}
function scan() {
  files = new Map();
  warnings = [];
  broken = [];
  targets = Object.fromEntries(
    Object.entries(destinations)
      .map(([app, folder]) => [app, path.join(home, folder, "skills")])
      .filter(([, dir]) => validDir(dir))
      .map(([app, dir]) => [app, short(dir)]),
  );
  function add(p, app, kind) {
    try {
      const real = fs.realpathSync(p),
        stat = fs.statSync(real);
      if (!stat.isFile()) return;
      if (!/\.md$/i.test(real)) {
        warnings.push(short(p) + " points outside Markdown");
        return;
      }
      const id = digest(real),
        alias = { app, path: short(p) };
      if (files.has(id)) {
        const f = files.get(id);
        if (!f.paths.some((a) => a.path === alias.path)) f.paths.push(alias);
        return;
      }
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
      const name =
        kind === "Skill"
          ? String(meta.name || path.basename(path.dirname(p)))
          : path.basename(p);
      files.set(id, {
        real,
        id,
        name,
        kind,
        paths: [alias],
        issue,
        linkable:
          kind === "Skill" &&
          /^skill\.md$/i.test(path.basename(real)) &&
          !["skills", "skills-cursor"].includes(
            path.basename(path.dirname(real)),
          ) &&
          !path.basename(path.dirname(real)).startsWith(".") &&
          real.startsWith(home + "/"),
        source: short(real),
        description: String(meta.description || ""),
        size: stat.size,
        time: stat.mtimeMs,
        version: digest(body),
      });
    } catch (e) {
      warnings.push(short(p) + " " + e.code);
    }
  }
  function walk(p, app, mode, seen = new Set()) {
    if (!fs.existsSync(p)) return;
    let real;
    try {
      real = fs.realpathSync(p);
    } catch {
      return;
    }
    if (seen.has(real)) return;
    const next = new Set([...seen, real]);
    for (const e of entries(p)) {
      if (
        [
          ".git",
          ".staging",
          ".archive",
          ".curator_backups",
          "node_modules",
          ".venv",
          "__pycache__",
          ".trash",
          ".cache",
        ].includes(e.name)
      )
        continue;
      const file = path.join(p, e.name);
      if (mode === "skill" && e.isSymbolicLink()) {
        try {
          fs.statSync(file);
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
        add(file, app, "Skill");
      else if (mode === "agent" && /\.md$/i.test(e.name))
        add(file, app, "Agent");
      else if (
        e.isDirectory() ||
        (e.isSymbolicLink() &&
          mode === "skill" &&
          fs.statSync(file, { throwIfNoEntry: false })?.isDirectory())
      )
        walk(
          file,
          app,
          mode === "plugin" && e.name === "skills" ? "skill" : mode,
          next,
        );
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
  return {
    targets,
    broken,
    files: [...files.values()].map(({ real, ...f }) => f),
    warnings,
  };
}
function backupList() {
  return entries(vault)
    .filter((e) => e.name.endsWith(".json"))
    .map((e) => JSON.parse(fs.readFileSync(path.join(vault, e.name), "utf8")))
    .sort((a, b) => b.time - a.time);
}
function write(real, body, mode) {
  const tmp = real + "." + randomUUID();
  fs.writeFileSync(tmp, body, { flag: "wx", mode: mode & 0o777 });
  fs.renameSync(tmp, real);
}
function action({ op, id, version, body, target }) {
  if (op === "scan") return scan();
  if (op === "history") return backupList();
  if (op === "restore") {
    const b = backupList().find((x) => x.id === id);
    if (!b || fs.realpathSync(path.dirname(b.real)) !== path.dirname(b.real))
      throw Error("Original folder unavailable");
    if (b.op === "link") {
      if (
        fs.lstatSync(b.real).ino !== b.ino ||
        fs.readlinkSync(b.real) !== b.src
      )
        throw Error("The link has changed");
      fs.unlinkSync(b.real);
      fs.unlinkSync(path.join(vault, id + ".json"));
      return scan();
    }
    if (b.op === "delete")
      fs.copyFileSync(path.join(vault, id), b.real, fs.constants.COPYFILE_EXCL);
    else {
      if (digest(fs.readFileSync(b.real)) !== b.after)
        throw Error("File has changed since this edit");
      write(b.real, fs.readFileSync(path.join(vault, id)), b.mode);
    }
    fs.chmodSync(b.real, b.mode & 0o777);
    fs.unlinkSync(path.join(vault, id + ".json"));
    fs.unlinkSync(path.join(vault, id));
    return scan();
  }
  const f = files?.get(id);
  if (!f || fs.realpathSync(f.real) !== f.real)
    throw Error("Rescan to locate this file");
  const old = fs.readFileSync(f.real),
    hash = digest(old);
  if (op === "read") return { body: old.toString(), version: hash };
  if (op === "link" && hash === version && hash === f.version)
    return linkSkill(f, target);
  if (hash !== version || !["save", "delete"].includes(op))
    throw Error("File changed on disk. Reopen it before continuing.");
  if (op === "save" && !Buffer.from(old.toString()).equals(old))
    throw Error("Only UTF-8 files can be edited");
  if (op === "save" && typeof body !== "string") throw Error("Missing text");
  const key = randomUUID(),
    mode = fs.statSync(f.real).mode;
  fs.mkdirSync(vault, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(vault, key), old, { mode: 0o600 });
  fs.writeFileSync(
    path.join(vault, key + ".json"),
    JSON.stringify({
      id: key,
      op,
      mode,
      real: f.real,
      name: f.name,
      time: Date.now(),
      after: op === "save" ? digest(body) : null,
    }),
    { mode: 0o600 },
  );
  if (op === "delete") fs.unlinkSync(f.real);
  else write(f.real, body, mode);
  return scan();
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
        res.end(JSON.stringify(action(JSON.parse(data))));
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
      res.statusCode = 400;
      res.end(JSON.stringify({ error: e.message }));
    }
  })
  .listen(port, "127.0.0.1", () => console.log("http://" + host));
