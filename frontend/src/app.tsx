import { Home, Minus, Plus, TreeDeciduous } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { Editor, type EditMode } from "./components/editor";
import { Inspector } from "./components/inspector";
import { ArchiveSearch } from "./components/search";
import { Tree } from "./components/tree";
import { Button } from "./components/ui/button";
import { personName, type Person, type View } from "./domain";

function useResource<T>(
  identity: string,
  load: () => Promise<T>,
  revision = 0,
) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    identity: string;
    load: () => Promise<T>;
    attempt: number;
    revision: number;
    value?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!identity) return;
    let current = true;
    void load()
      .then((value) => {
        if (current) setResult({ identity, load, attempt, revision, value });
      })
      .catch((reason: unknown) => {
        if (current)
          setResult((previous) => ({
            identity,
            load,
            attempt,
            revision,
            value: previous?.identity === identity ? previous.value : undefined,
            error:
              reason instanceof Error
                ? reason.message
                : "The archive could not be reached.",
          }));
      });
    return () => {
      current = false;
    };
  }, [identity, load, attempt, revision]);
  const same = result?.identity === identity;
  const settled =
    same &&
    result.load === load &&
    result.attempt === attempt &&
    result.revision === revision;
  return {
    value: same ? result.value : undefined,
    error: settled ? result.error : undefined,
    loading: Boolean(identity) && !settled,
    retry: () => setAttempt((number) => number + 1),
  };
}

const views = [
  ["ancestors", "Ancestors"],
  ["descendants", "Descendants"],
  ["extended", "Extended family"],
] as const;
const DEFAULT_DEPTH = 2;

export function App() {
  const bootstrap = useResource("home", api.home);
  const [homeOverride, setHomeOverride] = useState("");
  const [activeFocus, setFocus] = useState("");
  const [focusVersion, setFocusVersion] = useState(0);
  const [activeSelection, setSelected] = useState("");
  const [view, setView] = useState<View>("extended");
  const [depth, setDepth] = useState(DEFAULT_DEPTH);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<EditMode>();
  const [locate, setLocate] = useState<string>();
  const [notice, setNotice] = useState("");
  const [homeError, setHomeError] = useState("");
  const home = homeOverride || bootstrap.value?.id || "";
  const focus = activeFocus || home;
  const selected = activeSelection || focus;

  const loadGraph = useCallback(
    () => api.graph(focus, view, depth, blocked, expanded),
    [focus, view, depth, blocked, expanded],
  );
  const loadDetail = useCallback(() => api.relationships(selected), [selected]);
  const graph = useResource(focus, loadGraph, revision);
  const detail = useResource(selected, loadDetail, revision);
  const selectedPerson =
    detail.value?.people.find((person) => person.id === selected) ??
    graph.value?.people.find((person) => person.id === selected);

  useEffect(() => {
    if (!locate || graph.loading || graph.error || !graph.value) return;
    if (!graph.value.people.some((person) => person.id === locate)) {
      setFocus(locate);
      setBlocked([]);
      setExpanded([]);
    }
  }, [locate, graph.loading, graph.error, graph.value]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4400);
    return () => clearTimeout(timer);
  }, [notice]);

  function changeFocus(id: string) {
    setFocus(id);
    setFocusVersion((version) => version + 1);
    setSelected(id);
    setBlocked([]);
    setExpanded([]);
    setDepth(DEFAULT_DEPTH);
    setLocate(undefined);
  }

  function selectCard(id: string) {
    setSelected(id);
    setLocate(undefined);
    if (window.matchMedia("(max-width: 760px)").matches) {
      document
        .getElementById("person-inspector")
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }

  function toggleBranch(id: string, branch: "open" | "closed" | "more") {
    setLocate(undefined);
    if (branch === "open") {
      setBlocked((all) => [...new Set([...all, id])]);
      setExpanded((all) => all.filter((item) => item !== id));
    } else {
      setBlocked((all) => all.filter((item) => item !== id));
      if (branch === "more") setExpanded((all) => [...new Set([...all, id])]);
    }
  }

  function changeView(next: View) {
    if (next === view) return;
    setView(next);
    setBlocked([]);
    setExpanded([]);
    setLocate(undefined);
  }

  async function makeHome(id: string) {
    setHomeError("");
    try {
      await api.setHome(id);
      setHomeOverride(id);
      setNotice("Home person updated.");
    } catch (reason) {
      setHomeError(
        reason instanceof Error ? reason.message : "Home could not be updated.",
      );
    }
  }

  function saved(person?: Person) {
    if (editor?.kind === "home" && person) {
      setHomeOverride(person.id);
      changeFocus(person.id);
    }
    if (editor?.kind === "relative" && person) {
      const allowed =
        (view === "ancestors" &&
          ["father", "mother", "parent"].includes(editor.action)) ||
        (view === "descendants" && editor.action === "child");
      if (view !== "extended" && !allowed) changeView("extended");
      setBlocked((ids) => ids.filter((id) => id !== editor.person.id));
      setExpanded((ids) => [...new Set([...ids, editor.person.id])]);
      setSelected(person.id);
      setLocate(person.id);
      setNotice(`${personName(person)} linked to the tree.`);
    } else {
      setNotice(
        editor?.kind === "home"
          ? "Your family tree is ready."
          : "Changes saved.",
      );
    }
    setRevision((value) => value + 1);
    setEditor(undefined);
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">
            <TreeDeciduous aria-hidden="true" strokeWidth={1.35} />
          </span>
          <span className="brand-word" lang="uk">
            корінь
          </span>
          <span className="brand-subtitle">Family archive</span>
        </div>
        <div className="topbar-tools">
          {home && (
            <Button variant="outline" onClick={() => changeFocus(home)}>
              <Home /> Home
            </Button>
          )}
          <ArchiveSearch onPick={(person) => changeFocus(person.id)} />
        </div>
      </header>
      {homeError && (
        <p className="app-alert error-note" role="alert">
          {homeError}
        </p>
      )}
      <main className={`workspace${home ? " workspace-active" : ""}`}>
        <section className="tree-section" aria-label="Family tree">
          <div className="tree-toolbar">
            <h1>Family tree</h1>
            <div className="tree-tools">
              <div className="segment" role="group" aria-label="Tree view">
                {views.map(([value, label]) => (
                  <Button
                    key={value}
                    variant="ghost"
                    disabled={!home}
                    aria-pressed={view === value}
                    onClick={() => changeView(value)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {home && (
                <div
                  className="depth"
                  role="group"
                  aria-label="Visible generations"
                >
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Remove generation"
                    disabled={depth <= 1}
                    onClick={() => {
                      setDepth(depth - 1);
                      setExpanded([]);
                      setLocate(undefined);
                    }}
                  >
                    <Minus />
                  </Button>
                  <span>
                    {depth} {depth === 1 ? "generation" : "generations"}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="Add generation"
                    disabled={depth >= 8}
                    onClick={() => {
                      setDepth(depth + 1);
                      setLocate(undefined);
                    }}
                  >
                    <Plus />
                  </Button>
                </div>
              )}
            </div>
          </div>
          <div className="canvas">
            {graph.value && focus && (
              <Tree
                graph={graph.value}
                focus={focus}
                selected={selected}
                home={home}
                view={view}
                blocked={blocked}
                locateId={locate}
                focusVersion={focusVersion}
                loading={graph.loading}
                onBranch={toggleBranch}
                onSelect={selectCard}
              />
            )}
            {(bootstrap.loading || (graph.loading && !graph.value)) && (
              <p className="canvas-message" role="status">
                Opening the archive…
              </p>
            )}
            {((bootstrap.error && !home) || graph.error) && (
              <div className="canvas-message" role="alert">
                {graph.error ?? bootstrap.error}
                <Button
                  variant="outline"
                  onClick={focus ? graph.retry : bootstrap.retry}
                >
                  Retry
                </Button>
              </div>
            )}
            {bootstrap.value && !focus && (
              <div className="empty-state">
                <div className="empty-mark">
                  <TreeDeciduous
                    size={45}
                    strokeWidth={1.15}
                    aria-hidden="true"
                  />
                </div>
                <h2>Start with yourself</h2>
                <p>
                  Add your own record, then build the tree one relative at a
                  time.
                </p>
                <Button onClick={() => setEditor({ kind: "home" })}>
                  <Plus /> Add yourself
                </Button>
              </div>
            )}
            {graph.value && (
              <div className="canvas-legend" aria-label="Relationship legend">
                <span>
                  <i /> Parentage
                </span>
                <span>
                  <i /> Partnership
                </span>
              </div>
            )}
          </div>
          {graph.value?.limited && (
            <p className="tree-limit" role="status">
              This view has reached 180 people. Focus on a relative to explore
              their branch.
            </p>
          )}
        </section>
        {home && (
          <Inspector
            person={selectedPerson}
            home={home}
            focus={focus}
            detail={detail.value}
            graph={graph.value}
            loading={detail.loading}
            error={detail.error}
            retry={detail.retry}
            onEdit={setEditor}
            onFocus={changeFocus}
            onHome={makeHome}
          />
        )}
      </main>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {editor && (
        <Editor
          mode={editor}
          onClose={() => setEditor(undefined)}
          onSaved={saved}
        />
      )}
    </div>
  );
}
