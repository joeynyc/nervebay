import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  Search,
  Plus,
  Check,
  Link2,
  ChevronRight,
  X,
  ArrowDown,
  Copy,
  GitCompare,
  FileWarning,
  Unlink,
  BookOpen,
  Activity,
} from "lucide-react";
import { lineDiff } from "./linediff.js";
const has = (f, a) => !a || f.paths.some((p) => p.app === a);
export const plural = (n, one) => (n === 1 ? one : one + "s");
const norm = (f) => f.name.toLowerCase().trim();
const search = (f, q) =>
  [f.name, f.source, f.description, ...f.paths.map((p) => p.app + " " + p.path)]
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase());
const group = (fs, key) =>
  Object.values(Object.groupBy(fs, key)).sort((a, b) =>
    a[0].name.localeCompare(b[0].name),
  );
// Plugin caches can be replaced by updates, so offer lasting copies first.
const stableFirst = (list) =>
  list.toSorted((a, b) => Number(a.cached) - Number(b.cached));
function clip(s, max = 350) {
  if (!s || s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  const base = space > max * 0.6 ? cut.slice(0, space) : cut;
  return base.replace(/[\s.,;:!?-]+$/, "") + "…";
}
function Compare({ items, api, open, close }) {
  const [left, L] = useState(0),
    [right, R] = useState(
      Math.max(
        1,
        items.findIndex((f) => f.version !== items[0].version),
      ),
    ),
    [parts, D] = useState([]),
    [loading, setLoading] = useState(true),
    [error, E] = useState("");
  const prevFocus = useRef(document.activeElement);
  const handleClose = useCallback(() => {
    close();
    const el = prevFocus.current;
    if (el && el.isConnected && typeof el.focus === "function") el.focus();
  }, [close]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleClose]);
  const a = items[left],
    b = items[right];
  useEffect(() => {
    let live = true;
    D([]);
    E("");
    setLoading(true);
    Promise.all([a, b].map((f) => api("read", { id: f.id })))
      .then(([x, y]) => {
        if (!live) return;
        if (x.version !== a.version || y.version !== b.version)
          throw Error("File changed. Close and rescan.");
        const result = lineDiff(x.body, y.body, {
          maxEditLength: 5000,
          timeout: 400,
        });
        if (!result)
          throw Error(
            "Too many changes for an inline comparison. Open the files individually.",
          );
        D(result);
        setLoading(false);
      })
      .catch((e) => {
        if (live) {
          E(e.message);
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [a, b, api]);
  return (
    <div
      className="shade"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <dialog
        open
        className="compare"
        aria-modal="true"
        aria-labelledby="compare-title"
      >
        <div className="bar">
          <h2 id="compare-title">Compare Markdown</h2>
          <span />
          <button onClick={handleClose}>
            <X aria-hidden="true" />
            Close
          </button>
        </div>
        {[left, right].map((i, j) => (
          <div className="pick" key={j}>
            <b>{j ? "B" : "A"}</b>
            <select
              aria-label={j ? "Second file" : "First file"}
              value={i}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (n === (j ? left : right)) {
                  L(right);
                  R(left);
                } else (j ? R : L)(n);
              }}
            >
              {items.map((f, k) => (
                <option key={f.id} value={k}>
                  {f.paths[0].app} · {f.source}
                </option>
              ))}
            </select>
            <button
              className="border"
              onClick={() => {
                close();
                open(items[i]);
              }}
            >
              Open {j ? "B" : "A"}
            </button>
          </div>
        ))}
        <div className="sub">
          {a.version === b.version
            ? "Identical Markdown · Other files in the folders may differ."
            : "Removed lines (−) are red, added lines (+) are green."}
        </div>
        {error ? (
          <aside className="danger" role="alert">
            {error}
          </aside>
        ) : loading ? (
          <div className="sub">Comparing files…</div>
        ) : (
          <pre className="patch">
            {parts.flatMap((p, i) => {
              const cls = p.added ? "add" : p.removed ? "remove" : "same";
              const sign = p.added ? "+" : p.removed ? "−" : " ";
              return p.value
                .replace(/\r?\n$/, "")
                .split(/\r?\n/)
                .map((line, j) => (
                  <span key={`${i}-${j}`} className={cls}>
                    <span className="gutter" aria-hidden="true">
                      {sign}
                    </span>
                    {line}
                  </span>
                ));
            })}
          </pre>
        )}
      </dialog>
    </div>
  );
}
function Health({
  data: { files, broken = [], warnings },
  apps,
  open,
  api,
  notify,
  skills,
  q,
  app,
  hasFilters,
  clearFilters,
}) {
  const [mode, M] = useState(1),
    [compare, C] = useState(null);
  const closeCompare = useCallback(() => C(null), []);
  const scoped = files.filter((f) => has(f, app));
  const groups = [
    [
      "Identical copies",
      Copy,
      "sev-info",
      "These skills have the same text. Each app may need its own copy, so it’s usually fine to leave them alone.",
      group(skills, (f) => f.version).filter((g) => g.length > 1),
    ],
    [
      "Different versions",
      GitCompare,
      "sev-warn",
      "These skills share a name but have different instructions. Choose Compare to see what changed.",
      group(skills, norm).filter(
        (g) => new Set(g.map((f) => f.version)).size > 1,
      ),
    ],
    [
      "Missing details",
      FileWarning,
      "sev-warn",
      "Some skills have a missing or invalid name, description or header. Open a file to review the first few lines.",
      skills.filter((f) => f.issue).map((f) => [f]),
    ],
    [
      "Broken links",
      Unlink,
      "sev-danger",
      "These paths have missing targets or link loops. Check the original folders before relinking.",
      broken.map((b) => [{ name: b.path, source: b.target, paths: [b] }]),
    ],
    [
      "Large instructions",
      BookOpen,
      "sev-warn",
      "Global instructions over 16 KiB. Review long files for unnecessary context.",
      files
        .filter((f) => f.kind === "Global" && f.size > 16384)
        .map((f) => [f]),
    ],
  ].map(([name, Icon, sev, text, rows]) => [
    name,
    Icon,
    sev,
    text,
    rows.filter(
      (g) => g.some((f) => has(f, app)) && g.some((f) => search(f, q)),
    ),
  ]);
  const [name, Icon, _sev, text, rows] = groups[mode];
  return (
    <div className="audit">
      <div className="checks">
        <div className="meter">
          <Activity aria-hidden="true" />
          <strong>{scoped.length}</strong> {plural(scoped.length, "file")}{" "}
          checked
        </div>
        <select
          className="checkSelect"
          aria-label="What to review"
          value={mode}
          onChange={(e) => M(Number(e.target.value))}
        >
          {groups.map(([label, I, _s, _, g], i) => (
            <option key={label} value={i}>
              {label} ({g.length})
            </option>
          ))}
        </select>
        {groups.map(([label, I, sev, _, g], i) => (
          <button
            key={i}
            className={[i === mode && "on", sev, g.length === 0 && "is-zero"]
              .filter(Boolean)
              .join(" ")}
            aria-current={i === mode ? "true" : undefined}
            onClick={() => M(i)}
          >
            <I aria-hidden="true" />
            {label}
            <b>{g.length}</b>
          </button>
        ))}
        <p>
          Counts reflect search and source filters. Identical copies and version
          groups can overlap.
        </p>
      </div>
      <div className="results">
        <div className="summary">
          <h2>{name}</h2>
          <p>{text}</p>
          {warnings.length > 0 && (
            <details>
              <summary>
                {warnings.length} scan {plural(warnings.length, "warning")}
              </summary>
              {warnings.join("\n")}
            </details>
          )}
        </div>
        {rows.length === 0 && (
          <p>
            No matching findings.
            {hasFilters && (
              <button
                type="button"
                className="border"
                style={{ marginTop: 12 }}
                onClick={clearFilters}
              >
                Clear filters
              </button>
            )}
          </p>
        )}
        {rows.map((g, i) => {
          const f = g[0];
          return (
            <button
              key={i}
              className="finding"
              onClick={() =>
                mode === 3
                  ? navigator.clipboard
                      .writeText(f.name)
                      .then(() => notify("Link path copied"))
                      .catch(() => notify("Could not copy path"))
                  : g.length > 1
                    ? C(g)
                    : open(f)
              }
            >
              <div>
                <strong>{f.name}</strong>
                <small>
                  {mode === 3
                    ? "Points to " + f.source
                    : mode === 2
                      ? f.issue + " · " + f.source
                      : mode === 4
                        ? Math.ceil(f.size / 1024) + " KiB · " + f.source
                        : g.length +
                          " files · " +
                          [
                            ...new Set(
                              g.flatMap((x) => x.paths.map((p) => p.app)),
                            ),
                          ].join(", ")}
                </small>
              </div>
              <span>
                {mode === 3 ? "Copy path" : g.length > 1 ? "Compare" : "Review"}
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          );
        })}
      </div>
      {compare && (
        <Compare
          items={compare.map((c) => files.find((f) => f.id === c.id) || c)}
          {...{ api, open, close: closeCompare }}
        />
      )}
    </div>
  );
}
function Matrix({
  target,
  T,
  table,
  showTable,
  data: { targets = {} },
  skills,
  q,
  app,
  Logo,
  open,
  commit,
  notify,
  api,
  apps,
  hasFilters,
  clearFilters,
}) {
  const [plan, P] = useState(null),
    [busy, B] = useState(false),
    [err, setErr] = useState(""),
    [limit, L] = useState(60),
    [scrollCue, setScrollCue] = useState({ left: false, right: false });
  const wrapRef = useRef(null);
  const prevFocus = useRef(null);
  const openPlan = (next) => {
    prevFocus.current = document.activeElement;
    setErr("");
    P({ ...next, mode: next.f.cached ? "copy" : "link" });
  };
  const closePlan = useCallback(() => {
    setErr("");
    P(null);
    const el = prevFocus.current;
    if (el && el.isConnected && typeof el.focus === "function") el.focus();
  }, []);
  useEffect(() => {
    if (!plan) return;
    const fresh = (f) => skills.find((s) => s.id === f.id),
      f = fresh(plan.f);
    setErr("");
    P(f && { ...plan, f, choices: plan.choices.map(fresh).filter(Boolean) });
    if (!f) notify(plan.f.name + " was moved or deleted");
  }, [skills]);
  useEffect(() => {
    if (!plan) return;
    const onKey = (e) => {
      if (
        e.key === "Escape" &&
        !busy &&
        !document.querySelector(".shade.foreground")
      ) {
        closePlan();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [plan, busy, closePlan]);
  const columns = [
    ...new Set([
      ...Object.keys(targets),
      ...apps.filter((a) => skills.some((f) => has(f, a))),
    ]),
  ];
  const groups = useMemo(() => group(skills, norm), [skills]);
  const rows = groups.filter(
    (g) =>
      g.some((f) => has(f, app) && search(f, q)) &&
      (!target || !g.some((f) => has(f, target))),
  );
  const linkableRows = rows.filter((g) =>
    g.some((f) => f.linkable && has(f, app)),
  );
  useEffect(() => L(60), [q, app, target]);
  const syncScroll = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setScrollCue((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  }, []);
  useEffect(() => {
    if (!table) {
      setScrollCue({ left: false, right: false });
      return;
    }
    const el = wrapRef.current;
    if (!el) return;
    syncScroll();
    const ro = new ResizeObserver(syncScroll);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    window.addEventListener("resize", syncScroll);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", syncScroll);
    };
  }, [table, columns.length, rows.length, limit, syncScroll]);
  async function install() {
    B(true);
    setErr("");
    try {
      const d = await api(plan.mode, {
        id: plan.f.id,
        version: plan.f.version,
        target: plan.app,
      });
      P(null);
      commit(d, "Added to " + plan.app);
    } catch (e) {
      setErr(e.message);
      notify(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <>
      <div className="steps">
        {target || table ? (
          <label>
            {table ? "Show skills missing from" : "Add to"}
            <select
              aria-label="Choose an app"
              value={target}
              onChange={(e) => T(e.target.value)}
            >
              <option value="">{table ? "All apps" : "Change app…"}</option>
              {Object.keys(targets).map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        ) : (
          <h2>Which app should get the skill?</h2>
        )}
        <button
          className="border"
          onClick={() => {
            showTable(!table);
            T("");
          }}
        >
          {table ? "Guided view" : "Compare all apps"}
        </button>
      </div>
      {!table ? (
        <div className="results guided">
          {!target ? (
            <>
              <p>
                Choose an app to see available skills. You’ll review the details
                before anything changes.
              </p>
              <div className="destinations">
                {Object.keys(targets).map((a) => (
                  <button className="border" key={a} onClick={() => T(a)}>
                    <Logo a={a} s={22} />
                    {a}
                    <ChevronRight aria-hidden="true" />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="summary">
                <h2>Available for {target}</h2>
                <p>
                  Skills already found in {target} are hidden. Select a skill to
                  review it before adding.
                </p>
              </div>
              {linkableRows.slice(0, limit).map((g) => {
                const choices = stableFirst(
                    g.filter((f) => f.linkable && has(f, app)),
                  ),
                  f = choices[0];
                return (
                  <button
                    className="finding"
                    key={f.id}
                    onClick={() =>
                      openPlan({ app: target, choices, f, inspect: false })
                    }
                  >
                    <Logo a={app || f.paths[0].app} s={22} />
                    <div>
                      <strong>{f.name}</strong>
                      <small>
                        {app || f.paths[0].app} · {f.description || f.source}
                      </small>
                    </div>
                    <b>Review</b>
                    <ChevronRight aria-hidden="true" />
                  </button>
                );
              })}
              {!linkableRows.length && (
                <p>
                  No skills to add. Try another app or clear your filters.
                  {hasFilters && (
                    <button
                      type="button"
                      className="border"
                      style={{ marginTop: 12 }}
                      onClick={clearFilters}
                    >
                      Clear filters
                    </button>
                  )}
                </p>
              )}
              {linkableRows.length > limit && (
                <button className="more border" onClick={() => L(limit + 60)}>
                  Show more ({linkableRows.length - limit} left)
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="matrixbar">
            <b>{rows.length} skills</b>
            {target && (
              <button className="border" onClick={() => T("")}>
                Show all skills
              </button>
            )}
            {scrollCue.right && (
              <small className="scroll-hint">
                Scroll right to see all {columns.length} apps →
              </small>
            )}
            <span>
              <Check aria-hidden="true" />
              Present <Plus aria-hidden="true" />
              Add skill <i aria-hidden="true">—</i>Inventory only
            </span>
          </div>
          <div
            className={[
              "gridscroll",
              scrollCue.left && "scroll-left",
              scrollCue.right && "scroll-right",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <div className="gridwrap" ref={wrapRef} onScroll={syncScroll}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Skill name</th>
                    {columns.map((a) => (
                      <th
                        scope="col"
                        key={a}
                        title={targets[a] || "Inventory only"}
                      >
                        <Logo a={a} />
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((g) => (
                    <tr key={norm(g[0])}>
                      <th scope="row">
                        <button
                          title={g[0].name}
                          onClick={() =>
                            open(g.find((f) => has(f, app)) || g[0])
                          }
                        >
                          {g[0].name}
                        </button>
                      </th>
                      {columns.map((a) => {
                        const present = g.filter((f) => has(f, a)),
                          choices = present.length
                            ? present
                            : stableFirst(g.filter((f) => f.linkable));
                        const label = present.length
                          ? "Open " +
                            g[0].name +
                            " in " +
                            a +
                            (present.length > 1
                              ? " (" + present.length + " copies)"
                              : "")
                          : "Add " + g[0].name + " to " + a;
                        return (
                          <td key={a}>
                            {present.length ||
                            (targets[a] && choices.length) ? (
                              <button
                                title={label}
                                aria-label={label}
                                className={present.length ? "present" : ""}
                                onClick={() =>
                                  present.length === 1
                                    ? open(present[0])
                                    : openPlan({
                                        app: a,
                                        choices,
                                        f:
                                          choices.find((f) => has(f, app)) ||
                                          choices[0],
                                        inspect: !!present.length,
                                      })
                                }
                              >
                                {present.length ? (
                                  <>
                                    <Check aria-hidden="true" />
                                    {present.length > 1 && present.length}
                                  </>
                                ) : (
                                  <Plus aria-hidden="true" />
                                )}
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <p>
                  No matching skills.
                  {hasFilters && (
                    <button
                      type="button"
                      className="border"
                      style={{ marginTop: 12 }}
                      onClick={clearFilters}
                    >
                      Clear filters
                    </button>
                  )}
                </p>
              )}
              {rows.length > limit && (
                <button className="more border" onClick={() => L(limit + 100)}>
                  Show more ({rows.length - limit} left)
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {plan && (
        <div
          className="shade"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) closePlan();
          }}
        >
          <dialog
            open
            className="install"
            aria-modal="true"
            aria-labelledby="install-title"
          >
            <div className="bar">
              <h2 id="install-title">
                {plan.inspect ? "View in" : "Add to"} {plan.app}
              </h2>
              <span />
              <button disabled={busy} onClick={closePlan}>
                <X aria-hidden="true" />
                Close
              </button>
            </div>
            <strong>{plan.f.name}</strong>
            {plan.f.description && <p>{clip(plan.f.description, 350)}</p>}
            {plan.choices.length > 1 ? (
              <b>Choose which copy to use</b>
            ) : (
              <b>From {plan.f.paths[0].app}</b>
            )}
            <select
              hidden={plan.choices.length === 1}
              value={plan.f.id}
              aria-label="Source file"
              onChange={(e) => {
                const f = plan.choices.find((f) => f.id === e.target.value);
                P({ ...plan, f, mode: f.cached ? "copy" : "link" });
              }}
            >
              {plan.choices.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.paths[0].app} · {f.source}
                </option>
              ))}
            </select>
            <code>{plan.f.source}</code>
            {!plan.inspect && (
              <>
                <ArrowDown aria-hidden="true" />
                <code>
                  {targets[plan.app]}/{plan.f.source.split("/").at(-2)}
                </code>
                <div
                  className="switch addMode"
                  role="group"
                  aria-label="How to add it"
                >
                  {[
                    ["link", "Link"],
                    ["copy", "Copy"],
                  ].map(([mode, label]) => (
                    <button
                      key={mode}
                      aria-pressed={plan.mode === mode}
                      className={plan.mode === mode ? "on" : ""}
                      disabled={busy}
                      onClick={() => P({ ...plan, mode })}
                    >
                      {label}
                      {(mode === "copy") === !!plan.f.cached &&
                        " · Recommended"}
                    </button>
                  ))}
                </div>
                <p>
                  {plan.mode === "link"
                    ? "Both apps share one folder. Editing the original changes it for everyone, and deleting it breaks the link."
                    : plan.app +
                      " gets its own copy. Later changes to the original won’t reach it."}
                </p>
                <aside className="warn">
                  {plan.f.cached &&
                    plan.mode === "link" &&
                    "This skill belongs to a plugin. A plugin update may remove it and break the link. "}
                  Only add skills you trust. This includes any scripts in the
                  folder.
                </aside>
                <p>
                  Undo this in History. The app may need a restart or may not
                  support this skill.
                </p>
              </>
            )}
            {err && (
              <aside className="danger" role="alert">
                {err}
              </aside>
            )}
            <div className="bar">
              <button
                className="border"
                onClick={() => {
                  open(plan.f);
                }}
              >
                Read skill
              </button>
              <span />
              {!plan.inspect && (
                <button className="primary" disabled={busy} onClick={install}>
                  {plan.mode === "copy" ? (
                    <Copy aria-hidden="true" />
                  ) : (
                    <Link2 aria-hidden="true" />
                  )}
                  {busy ? "Adding…" : "Add to " + plan.app}
                </button>
              )}
            </div>
          </dialog>
        </div>
      )}
    </>
  );
}
export function Workspace(props) {
  const [q, Q] = useState(""),
    [app, A] = useState("");
  const { data, apps, view } = props;
  const [target, T] = useState(""),
    [table, showTable] = useState(false);
  useEffect(() => {
    if (!target && !table && view === 3) {
      A("");
      Q("");
    }
  }, [target, table, view]);
  const skills = useMemo(
    () => data.files.filter((f) => f.kind === "Skill"),
    [data],
  );
  const hasFilters = Boolean(q || app);
  const clearFilters = () => {
    Q("");
    A("");
  };
  const Tab = view === 2 ? Health : Matrix;
  return (
    <section className="workspace" role="main">
      <div className="intro">
        <div>
          <h1>{view === 2 ? "Review files" : "Add skills"}</h1>
          <p>
            {view === 2
              ? "Review possible issues. Nothing changes until you edit a file."
              : "Share a skill you already have with another app."}
          </p>
        </div>
        {(view === 2 || target || table) && (
          <>
            <div className="search">
              <Search aria-hidden="true" />
              <input
                type="search"
                aria-label={
                  view === 2 ? "Find a file or skill to review" : "Find a skill"
                }
                placeholder="Find a skill…"
                value={q}
                onChange={(e) => Q(e.target.value)}
              />
              {q && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => Q("")}
                >
                  <X aria-hidden="true" />
                </button>
              )}
            </div>
            <select
              aria-label="Filter source"
              value={app}
              onChange={(e) => A(e.target.value)}
            >
              <option value="">
                {view === 2 ? "All apps" : "From any app"}
              </option>
              {apps.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </>
        )}
      </div>
      <Tab
        {...{ target, T, table, showTable, hasFilters, clearFilters }}
        {...props}
        skills={skills}
        q={q}
        app={app}
      />
    </section>
  );
}
