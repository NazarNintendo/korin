import {
  Cake,
  ExternalLink,
  Flame,
  Link2,
  Link2Off,
  Pencil,
  Settings,
} from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  calendar,
  calendarEntry,
  calendarName,
  changed,
  label,
  seriesDate,
  type CalendarState,
  type Mode,
} from "../calendar";
import { formatDate, type Person } from "../domain";
import { useLocale } from "../locale";
import { Button } from "./ui/button";

const CalendarDialog = lazy(() => import("./calendar-dialog"));

export function CalendarPanel({ person }: { person: Person }) {
  const { language, t } = useLocale();
  const [state, setState] = useState<CalendarState>();
  const [version, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode | undefined>(() =>
    window.location.hash.startsWith("#calendar=")
      ? { type: "settings", result: window.location.hash.slice(10) }
      : undefined,
  );
  useEffect(() => {
    if (window.location.hash.startsWith("#calendar="))
      history.replaceState(null, "", location.pathname);
    let current = true;
    void calendar
      .state(person.id)
      .then((data) => {
        if (current) {
          setState(data);
          setFailed(false);
        }
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [person.id, version]);
  function saved() {
    setMode(undefined);
    refresh((v) => v + 1);
  }
  const settings = t(
    "Google Calendar settings",
    "Налаштування Google Календаря",
  );
  return (
    <section className="calendar-panel" aria-label="Google Calendar">
      <div className="calendar-row">
        <h3 className="section-label">Google Calendar</h3>
        <Button
          variant="ghost"
          size="icon"
          title={settings}
          aria-label={settings}
          onClick={() => setMode({ type: "settings" })}
        >
          <Settings />
        </Button>
      </div>
      {failed ? (
        <p role="alert">
          {t("Could not load links.", "Не вдалося завантажити зв’язки.")}{" "}
          <Button
            variant="outline"
            size="small"
            onClick={() => refresh((v) => v + 1)}
          >
            {t("Retry", "Повторити")}
          </Button>
        </p>
      ) : (
        (["birth", "death"] as const).map((kind) => {
          const link = state?.links.find((item) => item.entry.kind === kind);
          const entry = calendarEntry(person, kind);
          const name = label(kind, t);
          const Icon = kind === "birth" ? Cake : Flame;
          const why =
            kind === "death" && person.life_status === "living"
              ? t("This person is living.", "Ця людина жива.")
              : !calendarName(person)
                ? t(
                    "Enter a given name, patronymic or surname.",
                    "Укажіть ім’я, по батькові або прізвище.",
                  )
                : kind === "birth"
                  ? t(
                      "Enter an exact birth date with day, month and year.",
                      "Укажіть точну дату народження з днем, місяцем і роком.",
                    )
                  : t(
                      "Enter an exact death date with day, month and year.",
                      "Укажіть точну дату смерті з днем, місяцем і роком.",
                    );
          const view = t(
            `View ${name.toLowerCase()} in Google Calendar`,
            `Відкрити «${name}» у Google Календарі`,
          );
          const edit = t(
            `Edit ${name.toLowerCase()} series`,
            `Редагувати серію «${name}»`,
          );
          const add = t(
            `Add ${name.toLowerCase()} to Google Calendar`,
            `Додати «${name}» у Google Календар`,
          );
          return (
            <div key={kind}>
              <div className="calendar-row">
                <span className="calendar-kind">
                  <Icon size={16} aria-hidden />
                  {name}
                </span>
                {link ? (
                  <div className="calendar-controls">
                    <a
                      className="button button-ghost button-icon"
                      href={link.series.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={view}
                      aria-label={view}
                    >
                      <ExternalLink size={17} aria-hidden />
                    </a>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={edit}
                      aria-label={edit}
                      onClick={() => setMode({ type: "manage", link })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  </div>
                ) : (
                  <span
                    className="calendar-add"
                    tabIndex={entry ? undefined : 0}
                    aria-describedby={entry ? undefined : `reason-${kind}`}
                  >
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!entry || !state}
                      title={entry && state ? add : undefined}
                      aria-label={add}
                      aria-describedby={entry ? undefined : `reason-${kind}`}
                      onClick={() =>
                        entry &&
                        setMode(
                          state?.connected
                            ? { type: "add", entry }
                            : { type: "settings" },
                        )
                      }
                    >
                      {entry && state ? (
                        <Link2 aria-hidden />
                      ) : (
                        <Link2Off aria-hidden />
                      )}
                    </Button>
                    {!entry && (
                      <span role="tooltip" id={`reason-${kind}`}>
                        {why}
                      </span>
                    )}
                  </span>
                )}
              </div>
              {link && changed(link, entry) && (
                <div className="calendar-warning" role="status">
                  <strong>
                    {t("Review differences", "Перевірте розбіжності")}
                  </strong>
                  <div>
                    Korin · {calendarName(person)} ·{" "}
                    {formatDate(person[kind], language)}
                  </div>
                  <div>
                    {t("Google (last saved)", "Google (останній запис)")} ·{" "}
                    {link.series.title} · {seriesDate(link.series, t)}
                  </div>
                  <Button
                    size="small"
                    variant="outline"
                    onClick={() => setMode({ type: "manage", link })}
                  >
                    {t("Review", "Перевірити")}
                  </Button>
                </div>
              )}
            </div>
          );
        })
      )}
      {mode && state && (
        <Suspense
          fallback={<span role="status">{t("Opening…", "Відкриття…")}</span>}
        >
          <CalendarDialog
            mode={mode}
            person={person}
            connected={state.connected}
            close={() => setMode(undefined)}
            saved={saved}
          />
        </Suspense>
      )}
    </section>
  );
}
