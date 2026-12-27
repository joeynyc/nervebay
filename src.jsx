import React, {
  memo,
  useMemo,
  useState as state,
  useEffect as effect,
  useRef as ref,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Orbit,
  Activity,
  Grid3X3,
  Network,
  Rows3,
  History,
  RefreshCw,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  FileText,
  Layers3,
  Box,
  Plus,
  Minus,
  Scan,
  Trash2,
  X,
  Check,
  Copy,
  Link2,
  Save,
  ArrowLeft,
  Undo2,
  TriangleAlert,
  Folder,
  Globe,
  Braces,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { parse as parseYaml } from "yaml";
import "@fontsource-variable/inter/index.css";
import "./style.css";
import { Workspace, plural } from "./workspace.jsx";
import "./workspace.css";
const info = {
  "Claude Desktop": ["claude-color", "#fdac81"],
  Codex: ["codex-color", "#60aaff"],
  "Claude Code": ["claude-color", "#ff9065"],
  Hermes: ["hermesagent", "#ffca61"],
  Gemini: ["gemini-color", "#a98aff"],
  OpenClaw: ["openclaw-color", "#ff656e"],
  OMP: ["", "#83e1aa"],
  Pi: ["pi", "#ee8cda"],
  Shared: ["", "#5de1d0"],
  "Grok Build": ["grok", "#ccd9ed"],
  Copilot: ["githubcopilot", "#98baff"],
  "Grok Build CLI": ["grok", "#ddd"],
  OpenCode: ["opencode", "#aaaaff"],
  Cline: ["cline", "#80ddef"],
  Antigravity: ["antigravity-color", "#9bafeb"],
  Goose: ["goose", "#efb053"],
  Qwen: ["qwen-color", "#a585ff"],
  Devin: ["devin-color", "#6ce0fb"],
};
const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(
    navigator.userAgentData?.platform || navigator.platform || "",
  );
function splitFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) return { meta: null, md: raw };
  try {
    const parsed = parseYaml(m[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const entries = Object.entries(parsed).filter(
        ([, v]) => v !== undefined && v !== null && v !== "",
      );
      if (entries.length) {
        return { meta: entries, md: raw.slice(m[0].length) };
      }
    }
  } catch {
    const entries = [];
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
      if (kv && kv[2].trim()) entries.push([kv[1], kv[2].trim()]);
    }
    if (entries.length) {
      return { meta: entries, md: raw.slice(m[0].length) };
    }
  }
  return { meta: null, md: raw };
}
function formatMetaValue(v) {
  if (Array.isArray(v)) {
    return v
      .map((item) =>
        item && typeof item === "object" ? JSON.stringify(item) : String(item),
      )
      .join(", ");
  }
  if (v && typeof v === "object") return JSON.stringify(v);
  return String(v);
}
const color = (a) => info[a]?.[1] || "#9db2d1";
function Logo({ a, s = 18 }) {
  if (a === "Claude Desktop") {
    return (
      <svg
        width={s}
        height={s}
        viewBox="0 0 24 24"
        aria-hidden="true"
        style={{ width: s, height: s, flex: "none" }}
      >
        <image
          href="/icons/claude-color.svg"
          x="0"
          y="0"
          width="18"
          height="18"
        />
        <rect
          x="10.5"
          y="11.5"
          width="12.5"
          height="9.5"
          rx="2"
          fill="#0e121a"
          stroke="#fdac81"
          strokeWidth="1.6"
        />
        <path
          d="M14.2 22.8h5.1"
          stroke="#fdac81"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  let icon = info[a]?.[0];
  const fallbackStyle = { width: s, height: s, color: color(a), flex: "none" };
  return icon ? (
    icon.endsWith("color") ? (
      <img width={s} height={s} alt="" src={"/icons/" + icon + ".svg"} />
    ) : (
      <i
        aria-hidden="true"
        style={{
          width: s,
          height: s,
          background: color(a),
          mask: "url(/icons/" + icon + ".svg) center/contain no-repeat",
        }}
      />
    )
  ) : a === "Shared" ? (
    <Layers3 size={s} aria-hidden="true" style={fallbackStyle} />
  ) : a === "OMP" ? (
    <Braces size={s} aria-hidden="true" style={fallbackStyle} />
  ) : (
    <Box size={s} aria-hidden="true" style={fallbackStyle} />
  );
}
async function api(op, args = {}) {
  const r = await fetch("/api", {
      method: "POST",
      headers: { "X-Orbit": "1" },
      body: JSON.stringify({ op, ...args }),
    }),
    d = await r.json();
  if (!r.ok) throw Object.assign(Error(d.error), { conflict: d.conflict });
  return d;
}
const matches = (f, a) => !a || f.paths.some((p) => p.app === a);
const coords = [
  [24, 25],
  [50, 15],
  [76, 25],
  [85, 52],
  [73, 78],
  [50, 86],
  [27, 78],
  [15, 52],
];
// Memoized, so moving the map or showing a tooltip skips every dot.
const Dots = memo(function Dots({ list, x, y, r, c, scale, T, open }) {
  return list.map((f, j) => {
    let angle = j * 2.39996,
      dist = Math.sqrt(
        (32 * scale) ** 2 +
          ((r * r - (32 * scale) ** 2) * (j + 0.5)) / list.length,
      ),
      cx = x + Math.cos(angle) * dist,
      cy = y + Math.sin(angle) * dist,
      dotOpacity = 0.45 + (j % 5) * 0.13;
    if (f.kind === "Agent") {
      const d = 2.9 * scale;
      return (
        <polygon
          key={f.id}
          data-dot=""
          points={`${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`}
          fill="#f5d061"
          fillOpacity={Math.max(0.7, dotOpacity)}
          style={{
            cursor: "pointer",
            stroke: "transparent",
            strokeWidth: 5,
            paintOrder: "stroke",
          }}
          onPointerEnter={(e) => T([e.clientX, e.clientY, f.name])}
          onPointerLeave={() => T(null)}
          onClick={() => {
            T(null);
            open(f);
          }}
        />
      );
    }
    return (
      <circle
        key={f.id}
        data-dot=""
        cx={cx}
        cy={cy}
        r={(f.kind === "Global" ? 2.45 : 1.2 + (j % 4) * 0.27) * scale}
        fill={f.kind === "Global" ? "#fff" : c}
        fillOpacity={dotOpacity}
        onPointerEnter={(e) => T([e.clientX, e.clientY, f.name])}
        onPointerLeave={() => T(null)}
        onClick={() => {
          T(null);
          open(f);
        }}
      />
    );
  });
});
function MapView({
  focus,
  focusOn,
  apps,
  files,
  active,
  select,
  open,
  expand,
  setExpand,
}) {
  const [zoom, Z] = state(1),
    [offset, O] = state([0, 0]),
    [tip, T] = state(null),
    [dims, D] = state([900, 700]);
  const area = ref(),
    drag = ref(),
    plane = ref(),
    settle = ref();
  effect(() => {
    let ro = new ResizeObserver(([e]) =>
      D([e.contentRect.width, e.contentRect.height]),
    );
    ro.observe(area.current);
    return () => ro.disconnect();
  }, []);
  const [w, h] = dims,
    scale = Math.min(w / 860, h / 670, 1.3);
  const [page, G] = state(0);
  const preferred = [
    "Claude Code",
    "Codex",
    "Hermes",
    "Gemini",
    "OpenClaw",
    "OMP",
    "Pi",
    "Shared",
    ...apps,
  ].filter((a, i, list) => apps.includes(a) && list.indexOf(a) === i);
  const ordered = focus
    ? apps
        .filter((a) => a !== focus && files.some((f) => matches(f, a)))
        .sort(
          (a, b) =>
            files.filter((f) => matches(f, b)).length -
            files.filter((f) => matches(f, a)).length,
        )
    : preferred;
  const start = page * 8 < ordered.length ? page * 8 : 0;
  const nodes = ordered.slice(start, start + 8);
  effect(() => {
    if (active && ordered.includes(active))
      G(Math.floor(ordered.indexOf(active) / 8));
  }, [active, apps.join(), focus]);

  const lists = useMemo(
    () => nodes.map((a) => files.filter((f) => matches(f, a))),
    [files, nodes.join()],
  );
  const points = nodes.map((a, i) => ({
    a,
    x: (w * coords[Math.floor((i * 8) / nodes.length)][0]) / 100,
    y: (h * coords[Math.floor((i * 8) / nodes.length)][1]) / 100,
    list: lists[i],
  }));
  const reset = () => {
    Z(1);
    O([0, 0]);
  };
  effect(reset, [active]);
  const change = (z) => Z(Math.max(0.65, Math.min(4, z)));
  return (
    <section className={"map " + (expand ? "expanded" : "")}>
      <div className="maphead">
        <h2>{focus ? "Shared skills" : "Orbit map"}</h2>
        {focus ? (
          <button className="pager" onClick={() => focusOn("")}>
            <ArrowLeft aria-hidden="true" />
            All apps
          </button>
        ) : null}
        {ordered.length > 8 && page > 0 && (
          <button
            className="border"
            style={{ padding: "6px 7px" }}
            aria-label="Previous apps"
            title="Previous apps"
            onClick={() => {
              G(page - 1);
              if (active) select("");
              reset();
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
        )}
        {ordered.length > 8 && (
          <button
            className="pager"
            onClick={() => {
              G(start + 8 >= ordered.length ? 0 : page + 1);
              if (active) select("");
              reset();
            }}
          >
            Apps {start + 1}–{start + nodes.length} of {ordered.length}{" "}
            <ChevronRight aria-hidden="true" />
          </button>
        )}
        <button
          aria-label={expand ? "Exit full screen" : "Expand map"}
          aria-pressed={expand}
          title={expand ? "Exit full screen" : "Toggle full screen"}
          onClick={() => setExpand(!expand)}
        >
          {expand ? (
            <Minimize2 aria-hidden="true" />
          ) : (
            <Maximize2 aria-hidden="true" />
          )}
        </button>
      </div>
      <div
        className="area"
        ref={area}
        onWheel={(e) => {
          // Scale the drawn map while the wheel turns, then redraw it sharp.
          const { style } = plane.current;
          style.willChange = "transform";
          clearTimeout(settle.current);
          settle.current = setTimeout(() => (style.willChange = ""), 150);
          change(zoom * Math.exp(-e.deltaY * 0.002));
        }}
        onPointerDown={(e) => {
          if (!e.target.closest("button,[data-dot]")) {
            drag.current = [e.clientX - offset[0], e.clientY - offset[1]];
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          // Whole pixels, because a fraction would redraw the map each move.
          if (drag.current)
            O([
              Math.round(e.clientX - drag.current[0]),
              Math.round(e.clientY - drag.current[1]),
            ]);
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <div
          className="plane"
          ref={plane}
          style={{
            transform:
              "translate(" +
              offset[0] +
              "px," +
              offset[1] +
              "px) scale(" +
              zoom +
              ")",
          }}
        >
          <svg width={w} height={h}>
            {[0.17, 0.28, 0.39, 0.5, 0.61].map((r) => (
              <ellipse
                key={r}
                cx={w / 2}
                cy={h / 2}
                rx={w * r}
                ry={h * r}
                fill="none"
                stroke="#839ec622"
                strokeDasharray={r === 0.39 ? "3 6" : "1 5"}
              />
            ))}
            {points.map(({ a, x, y, list }, i) => {
              const c = color(a),
                n = list.length,
                r = scale * (33 + Math.min(52, Math.sqrt(n) * 3.2)),
                dx = x - w / 2,
                dy = y - h / 2;
              return (
                <g key={a} opacity={active && active !== a ? 0.29 : 1}>
                  <defs>
                    <linearGradient
                      id={"g" + i}
                      x1="0"
                      y1="0"
                      x2="100%"
                      y2="100%"
                    >
                      <stop stopColor={c} stopOpacity=".8" />
                      <stop offset="1" stopColor={c} stopOpacity=".2" />
                    </linearGradient>
                  </defs>
                  <path
                    d={`M${w / 2},${h / 2} q${dx * 0.56 - dy * 0.19},${dy * 0.56 + dx * 0.19} ${dx},${dy}`}
                    stroke={"url(#g" + i + ")"}
                    fill="none"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={w / 2 + dx * 0.53 - dy * 0.095}
                    cy={h / 2 + dy * 0.53 + dx * 0.095}
                    r="2.3"
                    fill={c}
                    style={{ filter: "drop-shadow(0 0 4px " + c + ")" }}
                  />
                  <Dots {...{ list, x, y, r, c, scale, T, open }} />
                </g>
              );
            })}
          </svg>
          {points.map(({ a, x, y, list }) => (
            <button
              key={a}
              aria-pressed={active === a}
              className={
                "node " + (active === a ? "chosen" : active ? "dim" : "")
              }
              onClick={() => select(active === a ? "" : a)}
              style={{
                left: x,
                top: y,
                "--c": color(a),
                "--s": Math.max(0.75, scale),
              }}
            >
              <span>
                <Logo a={a} s={30} />
              </span>
              <b>
                {a} <small>{list.length}</small>
              </b>
            </button>
          ))}
          <button
            className="core"
            onClick={() => (focus ? focusOn("") : select(""))}
            title={focus ? "Return to all apps" : "Show all files"}
          >
            {focus ? (
              <Logo a={focus} s={25} />
            ) : (
              <Layers3 size={33} aria-hidden="true" />
            )}
            <strong>{files.length}</strong>
            <small>{focus ? focus : plural(files.length, "file")}</small>
          </button>
        </div>
      </div>
      {tip && (
        <div
          className="tip"
          style={{
            left: Math.max(12, Math.min(tip[0] + 10, window.innerWidth - 252)),
            top: Math.max(12, Math.min(tip[1] - 36, window.innerHeight - 48)),
          }}
        >
          {tip[2]}
        </div>
      )}
      <div className="foot">
        <div className="legend">
          <i aria-hidden="true" />
          Global <i aria-hidden="true" />
          Skill <i aria-hidden="true" />
          Agent
        </div>
        <div className="tools">
          <button
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => change(zoom - 0.2)}
          >
            <Minus aria-hidden="true" />
          </button>
          <button
            aria-label={"Reset zoom, currently " + Math.round(zoom * 100) + "%"}
            title="Reset zoom"
            onClick={reset}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => change(zoom + 0.2)}
          >
            <Plus aria-hidden="true" />
          </button>
          <button aria-label="Fit map" title="Fit map" onClick={reset}>
            <Scan aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
function Editor({ file: f, close, commit }) {
  const [doc, set] = state(null),
    [body, B] = state(""),
    [edit, E] = state(false),
    [del, D] = state(false),
    [err, F] = state(""),
    [busy, W] = state(false),
    [copied, C] = state(false),
    [pathsOpen, setPathsOpen] = state(false),
    [review, setReview] = state(false);
  const dlg = ref(),
    copyTimer = ref();
  effect(() => {
    const prev = document.activeElement;
    dlg.current?.focus();
    return () => {
      clearTimeout(copyTimer.current);
      if (prev && typeof prev.focus === "function") prev.focus();
    };
  }, []);
  effect(() => {
    api("read", { id: f.id })
      .then((d) => {
        set(d);
        B(d.body);
      })
      .catch((e) => F(e.message));
  }, []);
  const dirty = doc && body !== doc.body;
  const owners = [...new Set(f.paths.map((p) => p.app))].join(", ");
  const shared = f.paths.length > 1;
  const { meta, md } = splitFrontmatter(body);
  const exit = () => {
    if (!busy && (!dirty || confirm("Discard unsaved changes?"))) close();
  };
  effect(() => {
    function key(e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (del || review) {
          D(false);
          setReview(false);
        } else exit();
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "s" &&
        edit &&
        dirty &&
        !busy &&
        !review &&
        !del
      ) {
        e.preventDefault();
        if (shared) setReview(true);
        else run("save");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  effect(() => {
    function unload(e) {
      e.preventDefault();
      e.returnValue = true;
    }
    if (dirty) window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty]);
  async function run(op) {
    W(true);
    try {
      commit(
        await api(op, { id: f.id, version: doc.version, body }),
        op === "save"
          ? "Changes saved"
          : doc.folderFiles
            ? "Skill deleted"
            : "File deleted",
      );
    } catch (e) {
      F(e.message);
      W(false);
    }
  }
  return (
    <div
      className="shade foreground"
      onClick={(e) => {
        if (e.target === e.currentTarget && !dirty && !busy) close();
      }}
    >
      <dialog
        ref={dlg}
        open
        tabIndex={-1}
        className="editor"
        aria-modal="true"
        aria-labelledby="editor-title"
      >
        <div className="bar">
          <button className="border" onClick={exit}>
            <ArrowLeft aria-hidden="true" /> Back
          </button>
          <span />
          {f.kind === "Global" ? "Instructions" : f.kind} · {f.paths[0].app}
        </div>
        <h2 id="editor-title">{f.name}</h2>
        <div className="path">
          {f.source}
          <button
            aria-label="Copy file path"
            title={copied ? "Copied" : "Copy path"}
            onClick={() =>
              navigator.clipboard
                .writeText(f.source)
                .then(() => {
                  C(true);
                  clearTimeout(copyTimer.current);
                  copyTimer.current = setTimeout(() => C(false), 1800);
                })
                .catch(() => {})
            }
          >
            {copied ? (
              <Check aria-hidden="true" />
            ) : (
              <Copy aria-hidden="true" />
            )}
          </button>
        </div>
        {f.paths.length > 1 && (
          <details
            className="shared-paths"
            onToggle={(e) => setPathsOpen(e.currentTarget.open)}
          >
            <summary>
              Shared file · Changes affect {owners}.{" "}
              {pathsOpen ? "Hide paths" : "Show paths"}
            </summary>
            {f.paths.map((p) => (
              <div key={p.path}>
                {p.app} · {p.path}
              </div>
            ))}
          </details>
        )}
        {f.cached && (
          <aside className="warn">
            Cached plugin file. An update may overwrite changes.
          </aside>
        )}
        {err && (
          <aside className="danger" role="alert">
            {err}
          </aside>
        )}
        {doc && (
          <>
            <div className="bar">
              {edit || dirty ? (
                <div className="switch">
                  <button
                    className={!edit ? "on" : ""}
                    onClick={() => E(false)}
                  >
                    Preview
                  </button>
                  <button className={edit ? "on" : ""} onClick={() => E(true)}>
                    Edit file
                  </button>
                </div>
              ) : (
                <b>Preview</b>
              )}
              <span />
              {dirty
                ? "Unsaved changes"
                : new Date(f.time).toLocaleDateString()}
            </div>
            {edit ? (
              <textarea
                autoFocus
                spellCheck="false"
                readOnly={busy}
                value={body}
                onChange={(e) => {
                  B(e.target.value);
                  setReview(false);
                  D(false);
                }}
              />
            ) : (
              <article>
                {meta && (
                  <div className="frontmatter">
                    <dl>
                      {meta.map(([k, v]) => (
                        <React.Fragment key={k}>
                          <dt>{k}</dt>
                          <dd>{formatMetaValue(v)}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                  </div>
                )}
                {md.trim() && (
                  <div
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(marked.parse(md), {
                        FORBID_TAGS: [
                          "img",
                          "a",
                          "style",
                          "form",
                          "button",
                          "input",
                          "svg",
                          "video",
                          "audio",
                        ],
                        FORBID_ATTR: ["style"],
                      }),
                    }}
                  />
                )}
              </article>
            )}
            {review ? (
              <aside className="warn">
                Save changes to the shared original? This updates {owners}. You
                can undo this in History.
                <div className="bar">
                  <button disabled={busy} onClick={() => setReview(false)}>
                    Cancel
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => run("save")}
                  >
                    Save for all
                  </button>
                </div>
              </aside>
            ) : del ? (
              <aside className="danger" role="alert">
                Delete {f.name} from this Mac?{" "}
                {doc.folderFiles > 1
                  ? "This removes the whole skill folder (" +
                    doc.folderFiles +
                    " files) from " +
                    owners +
                    "."
                  : "This removes it from " + owners + "."}{" "}
                {f.kind === "Skill" && !doc.folderFiles
                  ? "Only SKILL.md is removed. Other files in the folder stay."
                  : ""}{" "}
                {shared ? "Links to it will stop working." : ""}{" "}
                {dirty ? "Unsaved edits will be lost." : ""} You can restore it
                in History.
                <div className="bar">
                  <button onClick={() => D(false)}>Cancel</button>
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() => run("delete")}
                  >
                    Confirm delete
                  </button>
                </div>
              </aside>
            ) : (
              <div className="bar">
                {edit && (
                  <button className="danger" onClick={() => D(true)}>
                    <Trash2 aria-hidden="true" />
                    {doc.folderFiles ? "Delete skill" : "Delete file"}
                  </button>
                )}
                <span />
                <button
                  className="primary"
                  disabled={(edit && !dirty) || busy}
                  onClick={() =>
                    !edit && !dirty
                      ? E(true)
                      : shared
                        ? setReview(true)
                        : run("save")
                  }
                >
                  {(edit || dirty) && <Save aria-hidden="true" />}
                  {!edit && !dirty
                    ? "Edit file"
                    : shared
                      ? "Review changes"
                      : "Save changes"}
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
function App() {
  const [focus, focusSet] = state("");
  const [data, S] = state({ files: [], warnings: [] }),
    [active, A] = state(""),
    [kind, K] = state("All"),
    [q, Q] = state(""),
    [view, V] = state(1),
    [expand, M] = state(false),
    [file, F] = state(null),
    [hist, H] = state(null),
    [loading, L] = state(true),
    [scanErr, setScanErr] = state(""),
    [restoring, setRestoring] = state(""),
    [msg, N] = state(""),
    [menu, U] = state(false),
    [sort, R] = state("Default"),
    [limit, P] = state(80),
    [histLimit, setHistLimit] = state(80);
  const { files, warnings } = data,
    input = ref(),
    timer = ref(),
    change = ref(0),
    list = ref(),
    histDlg = ref();
  effect(() => {
    if (!hist || file) return;
    const prev = document.activeElement;
    histDlg.current?.focus();
    return () => {
      if (prev && typeof prev.focus === "function") prev.focus();
    };
  }, [hist, file]);
  const apps = [
    ...new Set(files.flatMap((f) => f.paths.map((p) => p.app))),
  ].sort();
  const notify = (m) => {
    clearTimeout(timer.current);
    N(m);
    timer.current = setTimeout(() => N(""), 4500);
  };
  async function scan() {
    L(true);
    setScanErr("");
    try {
      const before = change.current,
        d = await api("scan");
      // A change made during the scan already returned a newer list.
      if (before !== change.current) return;
      // Keep an equal list, so the page doesn't redraw.
      S((old) => (JSON.stringify(old) === JSON.stringify(d) ? old : d));
      const n = d.files.length;
      if (files.length)
        notify("Scan complete · " + n + " " + plural(n, "file"));
    } catch (e) {
      setScanErr(e.message);
    } finally {
      L(false);
    }
  }
  effect(() => {
    // Show the last list at once, then what is on disk now.
    api("last")
      .then((d) => d && S(d))
      .catch(() => {})
      .then(scan);
  }, []);
  effect(() => {
    function key(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k" && !file) {
        e.preventDefault();
        M(false);
        (input.current || document.querySelector(".workspace input"))?.focus();
      }
      if (e.key === "Escape" && !file) {
        U(false);
        M(false);
        H(null);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [file]);
  effect(() => {
    P(80);
    if (list.current) list.current.scrollTop = 0;
  }, [kind, q, active, sort, view]);
  function select(a) {
    A(a);
    K(focus && a ? "Skill" : "All");
    Q("");
    U(false);
    M(false);
  }
  function commit(d, m) {
    change.current++;
    setScanErr("");
    S(d);
    F(null);
    H(null);
    notify(m + " · Recovery history updated");
    if (!d.files.some((f) => matches(f, active))) A("");
  }
  async function undo(b) {
    const added = { link: "link", copy: "copy" }[b.op];
    if (
      !confirm(
        added
          ? "Remove this " + added + " and keep the original skill?"
          : "Restore the previous version of " + b.name + "?",
      )
    )
      return;
    setRestoring(b.id);
    try {
      let d;
      try {
        d = await api("restore", { id: b.id });
      } catch (e) {
        if (
          !e.conflict ||
          !confirm(
            b.name +
              " has changed since then. Restore the older version anyway? The current version will be saved in History.",
          )
        )
          throw e;
        d = await api("restore", { id: b.id, force: true });
      }
      commit(
        d,
        b.op === "link"
          ? "Link removed"
          : b.op === "copy"
            ? "Copy removed"
            : "File restored",
      );
    } catch (e) {
      notify(e.conflict ? "Nothing was changed" : e.message);
    } finally {
      setRestoring("");
    }
  }
  const sharedFor = (a) =>
    files.filter(
      (f) =>
        f.kind === "Skill" && matches(f, a) && f.paths.some((p) => p.app !== a),
    );
  const scoped = focus ? sharedFor(focus) : files;
  const shared = files.filter((f) => f.paths.length > 1).length;
  function focusOn(a) {
    focusSet(a);
    select("");
    if (a) K("Skill");
  }
  const found = scoped.filter(
    (f) =>
      matches(f, active) &&
      (!q ||
        [
          f.name,
          f.description,
          f.source,
          ...f.paths.map((p) => p.app + " " + p.path),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase())),
  );
  const types = ["All", "Global", "Skill", "Agent"];
  const labels = {
    All: "All files",
    Global: "Instructions",
    Skill: "Skills",
    Agent: "Agents",
  };
  const hints = {
    All: "Choose an app or search below. Open a file to read it, then choose Edit file to make changes.",
    Global: "These files tell your apps how to behave and what to remember.",
    Skill:
      "Skills teach an app how to do a specific task. Open one to read its steps.",
    Agent: "These files define specialized assistants and their roles.",
  };
  const filtered = found
    .filter((f) => kind === "All" || kind === f.kind)
    .sort((a, b) =>
      sort === "Recent"
        ? b.time - a.time
        : sort === "Name"
          ? a.name.localeCompare(b.name)
          : types.indexOf(a.kind) - types.indexOf(b.kind),
    );
  return (
    <>
      <header>
        <div className="brand">
          <Orbit size={28} aria-hidden="true" />
          NerveBay
        </div>
        <nav className="switch" aria-label="Primary">
          {[
            [1, "Files"],
            [0, "Map"],
            [2, "Review"],
            [3, "Add skills"],
          ].map(([i, v]) => (
            <button
              key={v}
              aria-current={view === i ? "page" : undefined}
              className={view === i ? "on" : ""}
              onClick={() => {
                V(i);
                if (i !== view) select("");
                if (focus) focusOn("");
                U(false);
              }}
            >
              {
                [
                  <Network aria-hidden="true" />,
                  <Rows3 aria-hidden="true" />,
                  <Activity aria-hidden="true" />,
                  <Grid3X3 aria-hidden="true" />,
                ][i]
              }
              {v}
            </button>
          ))}
        </nav>
        <div className="actions">
          <button
            onClick={() =>
              api("history")
                .then((d) => {
                  setHistLimit(80);
                  H(d);
                })
                .catch((e) => notify(e.message))
            }
            title="Undo changes in History"
          >
            <History aria-hidden="true" />
            <span>History</span>
          </button>
          <button
            className="border"
            title="Rescan local files"
            disabled={loading}
            onClick={scan}
          >
            <RefreshCw aria-hidden="true" className={loading ? "spin" : ""} />
            <span>Rescan</span>
          </button>
        </div>
      </header>
      {view > 1 ? (
        <Workspace
          key={view}
          {...{ data, apps, view, api, Logo, open: F, commit, notify }}
        />
      ) : (
        <main className={view ? "library" : ""}>
          {!view && (
            <MapView
              {...{
                focus,
                focusOn,
                apps,
                files: scoped,
                active,
                select,
                open: F,
                expand,
                setExpand: M,
              }}
            />
          )}
          {view === 1 && (
            <nav className="appList" aria-label="Filter by app">
              <h2>My apps</h2>
              <div>
                {["", ...apps].map((a) => (
                  <button
                    key={a}
                    aria-pressed={a === active}
                    className={a === active ? "on" : ""}
                    onClick={() => {
                      A(a);
                      U(false);
                    }}
                  >
                    {a ? <Logo a={a} /> : <Layers3 aria-hidden="true" />}
                    {a || "All apps"}
                    <small>{files.filter((f) => matches(f, a)).length}</small>
                  </button>
                ))}
              </div>
            </nav>
          )}
          <section className="panel">
            <div className="line">
              <h2>{active || (view ? "Your AI files" : "Files on the map")}</h2>
              <span className="total">
                {filtered.length} {plural(filtered.length, "file")}
              </span>
            </div>
            <div className="guide">
              {view
                ? hints[kind]
                : focus
                  ? active
                    ? "Skills shared between " +
                      focus +
                      " and " +
                      active +
                      ". Open a file to read or edit it."
                    : "Choose an app on the map to see the skills it shares with " +
                      focus +
                      "."
                  : "Choose an app to see its files, or click a dot to open one."}
            </div>
            {!view && (
              <div className="relations">
                {focus ? (
                  <>
                    <button onClick={() => focusOn("")}>
                      <X aria-hidden="true" />
                      {focus}
                    </button>{" "}
                    {active ? " ↔ " + active : " · All connected apps"}
                  </>
                ) : (
                  <>
                    <Link2 aria-hidden="true" />
                    <select
                      aria-label="Explore shared skills"
                      value=""
                      onChange={(e) => focusOn(e.target.value)}
                    >
                      <option disabled value="">
                        See which apps share a skill
                      </option>
                      {apps.map((a) => (
                        <option
                          key={a}
                          value={a}
                          disabled={!sharedFor(a).length}
                        >
                          {a} · {sharedFor(a).length} shared
                        </option>
                      ))}
                    </select>
                    {active && sharedFor(active).length > 0 && (
                      <button onClick={() => focusOn(active)}>
                        See shared
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
            <div className="search">
              <Search aria-hidden="true" />
              <input
                ref={input}
                type="search"
                aria-label="Search files"
                placeholder="Search by name, task or file path…"
                value={q}
                onChange={(e) => Q(e.target.value)}
              />
              {q ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => Q("")}
                >
                  <X aria-hidden="true" />
                </button>
              ) : (
                <kbd>{isMac ? "⌘\u00A0K" : "Ctrl\u00A0K"}</kbd>
              )}
            </div>
            <div className="filters">
              <button
                className="border appFilter"
                aria-expanded={menu}
                aria-haspopup="listbox"
                onClick={() => U(!menu)}
              >
                {active ? <Logo a={active} /> : <Layers3 aria-hidden="true" />}
                {active || "All apps"}
                {!active && (
                  <small>
                    {focus
                      ? apps.filter(
                          (a) =>
                            a !== focus && scoped.some((f) => matches(f, a)),
                        ).length
                      : apps.length}
                  </small>
                )}
                <ChevronDown aria-hidden="true" />
              </button>
              {(active || q || kind !== "All" || focus) && (
                <button className="clear" onClick={() => focusOn("")}>
                  <X aria-hidden="true" />
                  Clear filters
                </button>
              )}
              <label className="sort">
                <SlidersHorizontal aria-hidden="true" />
                {sort === "Default"
                  ? "Sort by type"
                  : sort === "Recent"
                    ? "Newest first"
                    : "Name A–Z"}
                <select
                  aria-label="Sort files"
                  value={sort}
                  onChange={(e) => R(e.target.value)}
                >
                  {["Default", "Name", "Recent"].map((x) => (
                    <option key={x} value={x}>
                      {x === "Default"
                        ? "File type"
                        : x === "Recent"
                          ? "Newest first"
                          : "Name A–Z"}
                    </option>
                  ))}
                </select>
              </label>
              {menu && (
                <>
                  <div className="outside" onClick={() => U(false)} />
                  <div className="menu">
                    {[
                      "",
                      ...apps.filter(
                        (a) =>
                          !focus ||
                          (a !== focus && scoped.some((f) => matches(f, a))),
                      ),
                    ].map((a) => (
                      <button key={a} onClick={() => select(a)}>
                        {a ? <Logo a={a} /> : <Layers3 aria-hidden="true" />}
                        {a || "All apps"}
                        <small>
                          {scoped.filter((f) => matches(f, a)).length}
                        </small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="tabs" role="tablist">
              {(focus ? ["Skill"] : types).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={kind === t || !!focus}
                  className={kind === t || focus ? "selected" : ""}
                  onClick={() => K(t)}
                >
                  {labels[t]}
                  <small>
                    {t === "All"
                      ? found.length
                      : found.filter((f) => f.kind === t).length}
                  </small>
                </button>
              ))}
            </div>
            <div className="list" ref={list}>
              {warnings.length > 0 && (
                <details>
                  <summary>
                    {warnings.length} scan {plural(warnings.length, "warning")}
                  </summary>
                  {warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </details>
              )}
              {filtered.slice(0, limit).map((f) => {
                const p = f.paths.find(
                  (p) => !(active || focus) || p.app === (active || focus),
                );
                return (
                  <button className="row" key={f.id} onClick={() => F(f)}>
                    <div className="tile" style={{ "--c": color(p.app) }}>
                      <Logo a={p.app} s={21} />
                    </div>
                    <div className="desc" title={p.path}>
                      <strong>{f.name}</strong>
                      <small>
                        {p.app} ·{" "}
                        {f.kind === "Skill" && f.description
                          ? f.description
                          : p.path}
                      </small>
                    </div>
                    {view === 1 && (
                      <>
                        <span>
                          {f.kind === "Global" ? "Instructions" : f.kind}
                        </span>
                        <span>{new Date(f.time).toLocaleDateString()}</span>
                      </>
                    )}
                    {f.paths.length > 1 && (
                      <small className="links">
                        <Link2 aria-hidden="true" />
                        Shared · {f.paths.length}
                      </small>
                    )}
                    <ChevronRight aria-hidden="true" />
                  </button>
                );
              })}
              {limit < filtered.length && (
                <button className="more border" onClick={() => P(limit + 100)}>
                  Show more ({filtered.length - limit} left)
                </button>
              )}
              {!filtered.length && (
                <p>
                  {loading
                    ? "Scanning local files…"
                    : scanErr && !files.length
                      ? scanErr
                      : "No matching files. Try another search or clear your filters."}
                </p>
              )}
            </div>
            <footer>
              <i aria-hidden="true" />
              {loading
                ? "Scanning…"
                : scanErr
                  ? "Last scan failed"
                  : "Stored on this Mac"}
              <span>
                {shared} shared {plural(shared, "file")}
              </span>
            </footer>
          </section>
        </main>
      )}
      {file ? (
        <Editor
          file={files.find((f) => f.id === file.id) || file}
          close={() => F(null)}
          commit={commit}
        />
      ) : hist ? (
        <div
          className="shade foreground"
          onClick={(e) => {
            if (e.target === e.currentTarget && !restoring) H(null);
          }}
        >
          <dialog
            ref={histDlg}
            open
            tabIndex={-1}
            className={hist.items.length || hist.damaged ? "" : "history-empty"}
            aria-modal="true"
            aria-labelledby="history-title"
          >
            <div className="bar">
              <h2 id="history-title">Recovery history</h2>
              <span />
              <button
                aria-label="Close history"
                title="Close history"
                onClick={() => H(null)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <p>
              Undo installations and recover files you edit or delete here.
              Restore the newest change first.
            </p>
            <div className="list">
              {hist.damaged > 0 && (
                <aside>
                  {hist.damaged === 1
                    ? "1 damaged record was skipped. Its files are"
                    : hist.damaged +
                      " damaged records were skipped. Their files are"}{" "}
                  still in ~/.nervebay.
                </aside>
              )}
              {hist.items.length === 0 && <p>No changes yet.</p>}
              {hist.items.slice(0, histLimit).map((b) => (
                <div className="record" key={b.id} tabIndex={-1}>
                  {
                    {
                      link: "Linked",
                      copy: "Copied",
                      save: "Edited",
                      delete: "Deleted",
                    }[b.op]
                  }{" "}
                  · {new Date(b.time).toLocaleString()}
                  <p>{b.real}</p>
                  <button
                    className="border"
                    disabled={!!restoring}
                    onClick={() => undo(b)}
                  >
                    <Undo2 aria-hidden="true" />
                    {{ link: "Undo link", copy: "Undo copy" }[b.op] ||
                      "Restore"}
                  </button>
                </div>
              ))}
              {histLimit < hist.items.length && (
                <button
                  className="more border"
                  onClick={(e) => {
                    // The last click removes this button, so keep focus nearby.
                    if (histLimit + 100 >= hist.items.length)
                      e.currentTarget.previousElementSibling.focus();
                    setHistLimit(histLimit + 100);
                  }}
                >
                  Show more ({hist.items.length - histLimit} left)
                </button>
              )}
            </div>
          </dialog>
        </div>
      ) : null}
      {msg ? (
        <div className="toast" role="status" aria-live="polite">
          {msg}
        </div>
      ) : (
        scanErr && (
          <div className="toast" role="alert">
            The last scan failed, so this list may be out of date. Check that
            NerveBay is running, then choose Rescan. ({scanErr})
          </div>
        )
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
