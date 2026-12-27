import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { errorText } from "../api-errors";
import {
  calendar,
  calendarTitle,
  dateText,
  seriesDate,
  type Review,
  type Entry,
  type Kind,
  type Link,
} from "../calendar";
import { useLocale } from "../locale";
import { Button } from "./ui/button";

type Props = {
  kind: Kind;
  entry?: Entry;
  submit: (operation: () => Promise<void>) => void;
};

export function SeriesNotes({ entry }: { entry: Entry }) {
  return (
    <div className="calendar-notes">
      <div>
        <strong>Date of {entry.kind}:</strong> {dateText(entry.day)}
      </div>
      <div>
        <strong>Origin:</strong> korin
      </div>
    </div>
  );
}

export function CalendarReview({ kind, entry, submit }: Props) {
  const { t } = useLocale();
  const [data, setData] = useState<Review>();
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Link[]>([]);
  const [creating, setCreating] = useState(false);
  const [creationId] = useState(() => crypto.randomUUID());
  const [page, setPage] = useState(0);
  useEffect(() => {
    let current = true;
    void calendar
      .review(kind, entry?.person_id)
      .then((review) => {
        if (current) setData(review);
      })
      .catch((reason) => {
        if (current)
          setError(
            errorText(
              reason,
              t,
              t("Could not load series.", "Не вдалося завантажити серії."),
            ),
          );
      });
    return () => {
      current = false;
    };
  }, [entry, kind, t]);
  if (error)
    return (
      <p className="error-note" role="alert">
        {error}
      </p>
    );
  if (!data)
    return (
      <p role="status">
        {t("Checking yearly series…", "Перевіряємо щорічні серії…")}
      </p>
    );
  const { people, choices } = data;
  const suggested = choices.filter((choice) => choice.matches.length);
  const filtered = (all || search ? choices : suggested).filter(({ series }) =>
    `${series.title} ${seriesDate(series, t)}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  );
  const hasStrong = suggested.some((c) =>
    c.matches.some((m) => m.reason === "strong"),
  );
  const pageSize = 10;
  const reasons = {
    strong: t("Name and date match", "Ім’я та дата збігаються"),
    name: t("Name matches · check date", "Ім’я збігається · перевірте дату"),
    date: t("Date matches · check name", "Дата збігається · перевірте ім’я"),
  };
  const byId = new Map(
    people.map((candidate) => [candidate.entry.person_id, candidate]),
  );
  if (creating && entry)
    return (
      <>
        <strong>
          {t("New yearly series", "Нова щорічна серія")} · {calendarTitle(kind)}
        </strong>
        <p>{entry.name}</p>
        <SeriesNotes entry={entry} />
        <p>
          {t(
            "All day · Free · Repeats every year",
            "Увесь день · Вільно · Щороку",
          )}
        </p>
        <p className="muted">
          {t(
            "Pop-up reminders a week before at 09:00, the day before at 09:00 and at midnight on the day.",
            "Сповіщення за тиждень о 09:00, напередодні о 09:00 та опівночі в день події.",
          )}
        </p>
        {entry.day.endsWith("-02-29") && (
          <p>
            {t(
              "February 29 repeats only in leap years.",
              "29 лютого повторюється лише у високосні роки.",
            )}
          </p>
        )}
        {suggested.length > 0 && (
          <p className="calendar-warning">
            {t(
              "Possible matches exist. Check them before creating a new series.",
              "Є можливі збіги. Перевірте їх перед створенням серії.",
            )}
          </p>
        )}
        <div className="calendar-controls">
          <Button variant="outline" onClick={() => setCreating(false)}>
            {t("Back", "Назад")}
          </Button>
          <Button
            onClick={() => submit(() => calendar.create(entry, creationId))}
          >
            {t("Create series", "Створити серію")}
          </Button>
        </div>
      </>
    );
  return (
    <>
      {entry ? (
        <p>
          <strong>{entry.name}</strong> · {dateText(entry.day)} ·{" "}
          {calendarTitle(kind)}
        </p>
      ) : (
        <p>
          {t(
            "Select the people to link. Unselected events stay untouched. Only exact dates are eligible.",
            "Виберіть осіб для зв’язування. Решта подій залишаться без змін. Доступні лише записи з точними датами.",
          )}
        </p>
      )}
      <p className="muted">
        {t(
          `Suggested series: ${suggested.length} of ${choices.length} unlinked`,
          `Запропоновано серій: ${suggested.length} із ${choices.length} непов’язаних`,
        )}
      </p>
      {choices.length > 0 && (
        <div className="calendar-filters">
          <input
            type="search"
            aria-label={t("Search all series", "Пошук серед усіх серій")}
            placeholder={t("Search all series", "Пошук серед усіх серій")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => {
                setAll(e.target.checked);
                setPage(0);
              }}
            />
            {t("Show all", "Показати всі")}
          </label>
        </div>
      )}
      {filtered.length === 0 && (
        <p>{t("No matching series.", "Збігів немає.")}</p>
      )}
      <div className="calendar-results" key={page}>
        {filtered
          .slice(page * pageSize, (page + 1) * pageSize)
          .map(({ series, matches }) => {
            const item = selected.find(
              (link) => link.series.event_id === series.event_id,
            );
            const suggestedIds = new Set(
              matches.map((match) => match.person_id),
            );
            const options = [
              ...matches.map((match) => byId.get(match.person_id)!),
              ...people.filter(
                (candidate) => !suggestedIds.has(candidate.entry.person_id),
              ),
            ];
            const top = item
              ? matches.find((m) => m.person_id === item.entry.person_id)
              : matches[0];
            const best = byId.get(
              item?.entry.person_id ?? top?.person_id ?? "",
            );
            return (
              <div className="calendar-choice" key={series.event_id}>
                <div>
                  {!entry && (
                    <div className="calendar-source">Google Calendar</div>
                  )}
                  <a
                    href={series.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {series.title || t("Untitled", "Без назви")}{" "}
                    <ExternalLink size={13} />
                  </a>
                  <div>{seriesDate(series, t)}</div>
                  <small className="muted">
                    {top
                      ? reasons[top.reason]
                      : t("No suggestion", "Без пропозиції")}
                    {matches.length > 1 &&
                      t(" · Several candidates", " · Кілька кандидатів")}
                  </small>
                </div>
                {entry ? (
                  <Button
                    variant={item ? "default" : "outline"}
                    size="small"
                    aria-pressed={Boolean(item)}
                    onClick={() => setSelected(item ? [] : [{ entry, series }])}
                  >
                    {item ? t("Selected", "Вибрано") : t("Select", "Вибрати")}
                  </Button>
                ) : (
                  <div>
                    <div className="calendar-source">
                      {item
                        ? t("Selected in Korin", "Вибрано в Korin")
                        : best
                          ? t("Suggested in Korin", "Пропозиція Korin")
                          : "Korin"}
                    </div>
                    {best && (
                      <p>
                        {best.entry.name} · {dateText(best.entry.day)}
                        {best.aliases.length > 0 && (
                          <small className="muted">
                            {" "}
                            · {best.aliases.join(", ")}
                          </small>
                        )}
                      </p>
                    )}
                    <select
                      aria-label={t(
                        `Link ${series.title} to`,
                        `Зв’язати «${series.title}» з`,
                      )}
                      value={item?.entry.person_id ?? ""}
                      onChange={(e) => {
                        const next = byId.get(e.target.value);
                        const rest = selected.filter(
                          (link) => link.series.event_id !== series.event_id,
                        );
                        setSelected(
                          next
                            ? [...rest, { series, entry: next.entry }]
                            : rest,
                        );
                      }}
                    >
                      <option value="">
                        {t("Leave unlinked", "Не пов’язувати")}
                      </option>
                      {options.map(({ entry: target, aliases }) => (
                        <option
                          key={target.person_id}
                          value={target.person_id}
                          disabled={selected.some(
                            (link) =>
                              link !== item &&
                              link.entry.person_id === target.person_id,
                          )}
                        >
                          {suggestedIds.has(target.person_id) ? "★ " : ""}
                          {target.name} · {dateText(target.day)}
                          {aliases.length > 0 ? " · " + aliases.join(", ") : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            );
          })}
      </div>
      {filtered.length > pageSize && (
        <div className="calendar-row">
          <Button
            variant="ghost"
            size="small"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            {t("Previous", "Назад")}
          </Button>
          <span>
            {page + 1} / {Math.ceil(filtered.length / pageSize)}
          </span>
          <Button
            variant="ghost"
            size="small"
            disabled={(page + 1) * pageSize >= filtered.length}
            onClick={() => setPage(page + 1)}
          >
            {t("Next", "Далі")}
          </Button>
        </div>
      )}
      <div className="calendar-footer calendar-controls">
        {entry && (
          <Button
            variant="outline"
            disabled={hasStrong || selected.length > 0}
            onClick={() => setCreating(true)}
          >
            {t("New series…", "Нова серія…")}
          </Button>
        )}
        <Button
          disabled={!selected.length}
          onClick={() => submit(() => calendar.link(kind, selected))}
        >
          {entry
            ? t("Link existing series", "Пов’язати наявну серію")
            : t(
                `Link selected (${selected.length})`,
                `Пов’язати вибрані (${selected.length})`,
              )}
        </Button>
      </div>
      {entry && hasStrong && (
        <p className="muted">
          {t(
            "A series already matches the name and date. Select it to avoid a duplicate.",
            "Уже є серія з таким ім’ям і датою. Виберіть її, щоб уникнути дублювання.",
          )}
        </p>
      )}
    </>
  );
}
