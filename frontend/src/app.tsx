import { Home, Map as MapIcon, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { errorText } from "./api-errors";
import oakMark from "./assets/korin-oak.svg?no-inline";
import { Editor, type EditMode } from "./components/editor";
import { Inspector } from "./components/inspector";
import { RelationshipLegend } from "./components/relationship-legend";
import { ArchiveSearch } from "./components/search";
import { Tree } from "./components/tree";
import { Button } from "./components/ui/button";
import { personName, type Person, type View } from "./domain";
import { generationLabel, useLocale } from "./locale";
import { surnameGroups } from "./surname-map";

function useResource<T>(
  identity: string,
  load: () => Promise<T>,
  revision = 0,
) {
  const { t } = useLocale();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    identity: string;
    load: () => Promise<T>;
    attempt: number;
    revision: number;
    value?: T;
    failure?: { reason: unknown };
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
            failure: { reason },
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
    error:
      settled && result.failure
        ? errorText(
            result.failure.reason,
            t,
            t(
              "The archive could not be reached.",
              "Не вдалося підключитися до архіву.",
            ),
          )
        : undefined,
    loading: Boolean(identity) && !settled,
    retry: () => setAttempt((number) => number + 1),
  };
}

const views = [
  ["ancestors", "Ancestors", "Предки"],
  ["descendants", "Descendants", "Нащадки"],
  ["extended", "Extended family", "Уся родина"],
] as const;
const DEFAULT_DEPTH = 2;
const MAX_DEPTH = 20;

function ViewCount({ shown, total }: { shown?: number; total?: number }) {
  return (
    <span className="view-count">
      {shown ?? "—"}
      <span> / {total ?? "—"}</span>
    </span>
  );
}

export function App() {
  const { language, t, setLanguage } = useLocale();
  const bootstrap = useResource("home", api.home);
  const [homeOverride, setHomeOverride] = useState("");
  const [activeFocus, setFocus] = useState("");
  const [focusVersion, setFocusVersion] = useState(0);
  const [activeSelection, setSelected] = useState("");
  const [view, setView] = useState<View>("extended");
  const [depth, setDepth] = useState(DEFAULT_DEPTH);
  const [surnameMap, setSurnameMap] = useState(false);
  const [surnameSeed, setSurnameSeed] = useState<number>();
  const [highlightedSurname, setHighlightedSurname] = useState<string>();
  const [blocked, setBlocked] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<EditMode>();
  const [locate, setLocate] = useState<string>();
  const [notice, setNotice] = useState<[string, string]>();
  const [homeError, setHomeError] = useState("");
  const stats = useResource("archive-stats", api.stats, revision);
  const home = homeOverride || bootstrap.value?.id || "";
  const focus = activeFocus || home;
  const selected = activeSelection || focus;

  const loadGraph = useCallback(
    () => api.graph(focus, view, depth, blocked, expanded),
    [focus, view, depth, blocked, expanded],
  );
  const loadDetail = useCallback(() => api.relationships(selected), [selected]);
  const graph = useResource(focus, loadGraph, revision);
  const groups = useMemo(
    () =>
      surnameMap && graph.value
        ? surnameGroups(
            graph.value.people,
            focus,
            surnameSeed ?? 0,
            stats.value?.surnames,
          )
        : undefined,
    [surnameMap, graph.value, focus, surnameSeed, stats.value],
  );
  const highlightedGroup = groups?.find(
    (group) => group.key === highlightedSurname,
  );
  const detail = useResource(selected, loadDetail, revision);
  const selectedPerson =
    detail.value?.people.find((person) => person.id === selected) ??
    graph.value?.people.find((person) => person.id === selected);
  const emptyTree = bootstrap.value && !focus;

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
    const timer = setTimeout(() => setNotice(undefined), 4400);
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
    setHighlightedSurname(undefined);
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

  function toggleBranch(id: string, open: boolean) {
    setLocate(undefined);
    if (open) {
      setBlocked((all) => [...new Set([...all, id])]);
      setExpanded((all) => all.filter((item) => item !== id));
    } else {
      setBlocked((all) => all.filter((item) => item !== id));
      setExpanded((all) => [...new Set([...all, id])]);
    }
  }

  function changeView(next: View) {
    if (next === view) return;
    setView(next);
    setBlocked([]);
    setExpanded([]);
    setLocate(undefined);
    setHighlightedSurname(undefined);
  }

  async function makeHome(id: string) {
    setHomeError("");
    try {
      await api.setHome(id);
      setHomeOverride(id);
      setNotice(["Home person updated.", "Початкову особу змінено."]);
    } catch (reason) {
      setHomeError(
        errorText(
          reason,
          t,
          t(
            "Home could not be updated.",
            "Не вдалося змінити початкову особу.",
          ),
        ),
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
      setNotice([
        `${personName(person, t)} linked to the tree.`,
        `Запис «${personName(person, t)}» додано до дерева.`,
      ]);
    } else {
      setNotice(
        editor?.kind === "home"
          ? ["Your family tree is ready.", "Ваше родинне дерево готове."]
          : ["Changes saved.", "Зміни збережено."],
      );
    }
    setRevision((value) => value + 1);
    setEditor(undefined);
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img
            className="brand-icon"
            src={oakMark}
            alt=""
            width={47}
            height={47}
          />
          <span className="brand-word" lang="uk">
            корінь
          </span>
          <span className="brand-subtitle">
            {t("Family archive", "Родинний архів")}
          </span>
        </div>
        <div className="topbar-tools">
          {home && (
            <Button variant="outline" onClick={() => changeFocus(home)}>
              <Home /> {t("Home", "Додому")}
            </Button>
          )}
          <ArchiveSearch onPick={(person) => changeFocus(person.id)} />
          <label className="language-picker">
            <span className="sr-only">{t("Language", "Мова")}</span>
            <select
              value={language}
              onChange={(event) =>
                setLanguage(event.target.value === "uk" ? "uk" : "en")
              }
            >
              <option value="en" lang="en">
                English
              </option>
              <option value="uk" lang="uk">
                Українська
              </option>
            </select>
          </label>
        </div>
      </header>
      {homeError && (
        <p className="app-alert error-note" role="alert">
          {homeError}
        </p>
      )}
      <main className={`workspace${home ? " workspace-active" : ""}`}>
        <section
          className="tree-section"
          aria-label={t("Family tree", "Родинне дерево")}
        >
          <div className="tree-toolbar">
            <div className="tree-heading">
              <h1>{t("Family tree", "Родинне дерево")}</h1>
              <dl
                className="tree-stats"
                aria-label={t("Shown / in archive", "Показано / в архіві")}
              >
                <div
                  title={t(
                    "People shown / in archive",
                    "Показано людей / в архіві",
                  )}
                >
                  <dt>{t("People", "Люди")}</dt>
                  <dd>
                    <ViewCount
                      shown={
                        graph.value?.people.length ??
                        (emptyTree ? 0 : undefined)
                      }
                      total={stats.value?.people}
                    />
                  </dd>
                </div>
                <div
                  title={t(
                    "Generations in the longest parent–child line, shown / in archive",
                    "Покоління в найдовшій лінії батьків і дітей, показано / в архіві",
                  )}
                >
                  <dt>{t("Generations", "Покоління")}</dt>
                  <dd>
                    <ViewCount
                      shown={
                        graph.value?.generations ?? (emptyTree ? 0 : undefined)
                      }
                      total={stats.value?.generations}
                    />
                  </dd>
                </div>
              </dl>
              {stats.error && (
                <Button variant="ghost" size="small" onClick={stats.retry}>
                  {t("Retry statistics", "Оновити статистику")}
                </Button>
              )}
            </div>
            <div className="tree-tools">
              <div
                className="segment"
                role="group"
                aria-label={t("Tree view", "Вигляд дерева")}
              >
                {views.map(([value, en, uk]) => (
                  <Button
                    key={value}
                    variant="ghost"
                    disabled={!home}
                    aria-pressed={view === value}
                    onClick={() => changeView(value)}
                  >
                    {t(en, uk)}
                  </Button>
                ))}
              </div>
              {home && (
                <div className="tree-options">
                  <Button
                    className="surname-toggle"
                    variant="outline"
                    aria-pressed={surnameMap}
                    onClick={() => {
                      if (surnameSeed === undefined) {
                        setSurnameSeed(
                          crypto.getRandomValues(new Uint32Array(1))[0],
                        );
                      }
                      setSurnameMap(!surnameMap);
                      setHighlightedSurname(undefined);
                    }}
                  >
                    <MapIcon /> {t("Surname map", "Мапа прізвищ")}
                  </Button>
                  <div
                    className="depth"
                    role="group"
                    aria-label={t("Visible generations", "Видимі покоління")}
                  >
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={t("Remove generation", "Прибрати покоління")}
                      disabled={depth <= 1}
                      onClick={() => {
                        setDepth(depth - 1);
                        setExpanded([]);
                        setLocate(undefined);
                      }}
                    >
                      <Minus />
                    </Button>
                    <span>{generationLabel(depth, language)}</span>
                    <Button
                      variant="outline"
                      size="icon"
                      aria-label={t("Add generation", "Додати покоління")}
                      disabled={depth >= MAX_DEPTH}
                      onClick={() => {
                        setDepth(depth + 1);
                        setLocate(undefined);
                      }}
                    >
                      <Plus />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="tree-display">
            {groups && (
              <section
                className="surname-legend"
                aria-label={t("Surname legend", "Позначення прізвищ")}
              >
                <h2>{t("Surnames", "Прізвища")}</h2>
                {groups.length ? (
                  <ul>
                    {groups.map((group) => (
                      <li key={group.key}>
                        <button
                          className="surname-legend-button"
                          type="button"
                          title={t(
                            "People shown / in archive",
                            "Показано людей / в архіві",
                          )}
                          aria-pressed={group.key === highlightedGroup?.key}
                          onClick={() => {
                            setLocate(undefined);
                            setHighlightedSurname(
                              group.key === highlightedGroup?.key
                                ? undefined
                                : group.key,
                            );
                          }}
                        >
                          <i
                            style={{ backgroundColor: group.color }}
                            aria-hidden="true"
                          />
                          <span>
                            {group.name}{" "}
                            <span className="surname-count">
                              (
                              <ViewCount
                                shown={group.people.length}
                                total={group.total}
                              />
                              )
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {t(
                      "No known surnames in this view.",
                      "У цьому вигляді немає відомих прізвищ.",
                    )}
                  </p>
                )}
              </section>
            )}
            <div
              className="canvas"
              data-surname-highlight={highlightedGroup ? true : undefined}
            >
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
                  surnameMap={groups}
                  highlightedGroup={highlightedGroup}
                  onBranch={toggleBranch}
                  onSelect={selectCard}
                />
              )}
              {(bootstrap.loading || (graph.loading && !graph.value)) && (
                <p className="canvas-message" role="status">
                  {t("Opening the archive…", "Відкриваємо архів…")}
                </p>
              )}
              {((bootstrap.error && !home) || graph.error) && (
                <div className="canvas-message" role="alert">
                  {graph.error ?? bootstrap.error}
                  <Button
                    variant="outline"
                    onClick={focus ? graph.retry : bootstrap.retry}
                  >
                    {t("Retry", "Повторити")}
                  </Button>
                </div>
              )}
              {emptyTree && (
                <div className="empty-state">
                  <img
                    className="empty-mark"
                    src={oakMark}
                    alt=""
                    width={74}
                    height={74}
                  />
                  <h2>{t("Start with yourself", "Почніть із себе")}</h2>
                  <p>
                    {t(
                      "Add your own record, then build the tree one relative at a time.",
                      "Створіть свій запис, а потім додавайте до дерева родичів.",
                    )}
                  </p>
                  <Button onClick={() => setEditor({ kind: "home" })}>
                    <Plus /> {t("Add yourself", "Додати себе")}
                  </Button>
                </div>
              )}
              {graph.value && <RelationshipLegend />}
            </div>
          </div>
          {graph.value?.limited && (
            <p className="tree-limit" role="status">
              {t(
                "This view has reached 180 people. Focus on a relative to explore their branch.",
                "У цьому вигляді вже показано 180 осіб. Виберіть родича, щоб переглянути його гілку.",
              )}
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
          {t(...notice)}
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
