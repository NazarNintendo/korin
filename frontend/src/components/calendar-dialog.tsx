import { ArrowRight, Cake, ExternalLink, Flame, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { errorText } from "../api-errors";
import oakMark from "../assets/korin-oak.svg?no-inline";
import {
  calendar,
  calendarEntry,
  calendarName,
  calendarTitle,
  label,
  seriesDate,
  type Link,
  type Mode,
  type Series,
} from "../calendar";
import { formatDate, type Person } from "../domain";
import { useLocale } from "../locale";
import { CalendarReview, SeriesNotes } from "./calendar-review";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

type Submit = (operation: () => Promise<void>) => void;

function Settings({
  connected,
  result,
  submit,
  review,
}: {
  connected: boolean;
  result?: string;
  submit: Submit;
  review: (mode: Mode) => void;
}) {
  const { t } = useLocale();
  const [file, setFile] = useState<File>();
  const redirect = location.origin + "/api/calendar/oauth/callback";
  async function connect() {
    if (!file) return;
    let web;
    try {
      web = JSON.parse(await file.text()).web;
    } catch {
      /* Show the same guidance for malformed files. */
    }
    if (
      !web?.client_id ||
      !web?.client_secret ||
      !web.redirect_uris?.includes(redirect)
    ) {
      throw new Error(
        t(
          "Choose a Google Web application JSON file with the redirect URI shown above.",
          "Виберіть JSON-файл вебзастосунку Google із зазначеною вище адресою переспрямування.",
        ),
      );
    }
    const { url } = await calendar.connect(web.client_id, web.client_secret);
    location.assign(url);
  }
  return (
    <>
      {result === "calendars" && (
        <p role="alert" className="error-note">
          {t(
            "The account must own exactly one calendar of each name below.",
            "В обліковому записі має бути по одному власному календарю з кожною із вказаних назв.",
          )}
        </p>
      )}
      {result === "failed" && (
        <p role="alert" className="error-note">
          {t(
            "Connection failed. Check the Calendar API, account and permissions.",
            "Не вдалося підключитися. Перевірте Calendar API, обліковий запис і дозволи.",
          )}
        </p>
      )}
      <p>
        {connected
          ? t("Connected to", "Підключено до")
          : t(
              "Use the Google account that owns",
              "Виберіть обліковий запис Google, якому належать",
            )}{" "}
        <strong>Birthdays</strong> {t("and", "та")}{" "}
        <strong>Death Anniversaries</strong>.
      </p>
      {connected && (
        <>
          <p className="muted">
            {t(
              "Review existing yearly series. Only the links you confirm will be saved in Korin.",
              "Перегляньте щорічні серії. У Korin збережуться лише підтверджені зв’язки.",
            )}
          </p>
          <div className="calendar-controls">
            {(["birth", "death"] as const).map((kind) => (
              <Button
                variant="outline"
                key={kind}
                onClick={() => review({ type: "review", kind })}
              >
                {kind === "birth"
                  ? t("Review birthdays", "Перевірити дні народження")
                  : t(
                      "Review death anniversaries",
                      "Перевірити річниці смерті",
                    )}
              </Button>
            ))}
          </div>
          <p className="muted">
            {t(
              "Disconnecting removes local credentials. Saved links and Google events remain.",
              "Від’єднання видалить локальні облікові дані. Зв’язки та події Google залишаться.",
            )}
          </p>
          <div className="calendar-controls">
            <Button
              variant="outline"
              onClick={() => submit(calendar.disconnect)}
            >
              {t("Disconnect", "Від’єднати")}
            </Button>
          </div>
        </>
      )}
      <details open={!connected} className="calendar-setup">
        <summary>
          {connected
            ? t("Reconnect", "Підключити знову")
            : t("Connect Google Calendar", "Підключити Google Календар")}
        </summary>
        <ol>
          <li>
            <a
              target="_blank"
              rel="noopener noreferrer"
              href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com"
            >
              {t(
                "Enable the Google Calendar API",
                "Увімкніть Google Calendar API",
              )}{" "}
              <ExternalLink size={13} />
            </a>{" "}
            {t(
              "in a separate Google Cloud project.",
              "в окремому проєкті Google Cloud.",
            )}
          </li>
          <li>
            {t(
              "Configure the OAuth consent screen. If the project is in Testing, add your Google account as a test user.",
              "Налаштуйте екран згоди OAuth. Якщо проєкт у режимі тестування, додайте свій обліковий запис Google до тестувальників.",
            )}
          </li>
          <li>
            <a
              target="_blank"
              rel="noopener noreferrer"
              href="https://console.cloud.google.com/auth/clients"
            >
              {t(
                "Create a Web application OAuth client",
                "Створіть клієнт OAuth типу «Вебзастосунок»",
              )}{" "}
              <ExternalLink size={13} />
            </a>{" "}
            {t(
              "with this authorized redirect URI.",
              "із цією дозволеною адресою переспрямування.",
            )}
            <code>{redirect}</code>
          </li>
          <li>
            {t(
              "Download the client JSON file and select it here.",
              "Завантажте JSON-файл клієнта та виберіть його тут.",
            )}
          </li>
        </ol>
        <input
          type="file"
          accept=".json,application/json"
          aria-label={t("OAuth client JSON", "JSON клієнта OAuth")}
          onChange={(e) => setFile(e.target.files?.[0])}
        />
        <p className="muted">
          {t(
            "Google grants permission to list calendars and manage events on calendars you own. Korin only uses events in the two named calendars and keeps credentials locally.",
            "Google надає дозвіл переглядати список календарів і керувати подіями у власних календарях. Korin працює лише з подіями у двох указаних календарях і зберігає облікові дані локально.",
          )}
        </p>
        <Button disabled={!file} onClick={() => submit(connect)}>
          {t("Continue with Google", "Продовжити з Google")}
        </Button>
      </details>
    </>
  );
}

function Manage({
  person,
  link,
  connected,
  submit,
  settings,
}: {
  person: Person;
  link: Link;
  connected: boolean;
  submit: Submit;
  settings: () => void;
}) {
  const { t, language } = useLocale();
  const [live, setLive] = useState<Series | null>();
  const [error, setError] = useState("");
  const [action, setAction] = useState<"delete" | "update">();
  const entry = calendarEntry(person, link.entry.kind);
  useEffect(() => {
    if (!connected) return;
    let current = true;
    void calendar
      .current(link.entry)
      .then((data) => {
        if (current) setLive(data);
      })
      .catch((reason) => {
        if (current)
          setError(
            errorText(
              reason,
              t,
              t(
                "Unable to check this series.",
                "Не вдалося перевірити цю серію.",
              ),
            ),
          );
      });
    return () => {
      current = false;
    };
  }, [connected, link, t]);
  const series = live ?? link.series;
  const missing = live === null;
  const Icon = link.entry.kind === "birth" ? Cake : Flame;
  return (
    <>
      <div className="calendar-comparison">
        <div className="calendar-record">
          <div className="calendar-brand">
            <img src={oakMark} width="28" height="28" alt="" />
            Korin
          </div>
          <div className="calendar-name">
            {calendarName(person) ||
              t("No current name", "Немає поточного імені")}
          </div>
          <div className="calendar-date">
            {formatDate(person[link.entry.kind], language)}
          </div>
        </div>
        <ArrowRight
          className="calendar-direction"
          aria-label={t("Sync to", "Синхронізувати з")}
        />
        <div className="calendar-record">
          <div className="calendar-brand">
            <Icon aria-hidden />
            {calendarTitle(link.entry.kind)}
          </div>
          {missing ? (
            <div className="calendar-name">
              {t("Series deleted", "Серію видалено")}
            </div>
          ) : (
            <a
              className="calendar-name"
              href={series.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {series.title || t("Untitled", "Без назви")}{" "}
              <ExternalLink size={14} aria-hidden />
            </a>
          )}
          <div className="calendar-date">
            {seriesDate(series, t)}
            {!live && t(" (last saved)", " (останній запис)")}
          </div>
        </div>
      </div>
      {error && (
        <p role="alert" className="error-note">
          {error}
        </p>
      )}
      {connected && live === undefined && !error && (
        <p role="status">
          {t("Checking Google Calendar…", "Перевірка Google Календаря…")}
        </p>
      )}
      {live &&
        (live.title !== link.series.title ||
          live.day !== link.series.day ||
          live.start !== link.series.start) && (
          <p className="calendar-warning" role="status">
            {t(
              "Google Calendar has changed since this link was saved. Check the current name and date above.",
              "Подія в Google Календарі змінилася після збереження зв’язку. Перевірте поточне ім’я й дату вище.",
            )}
          </p>
        )}
      {!entry && (
        <p>
          {t(
            "A current name and an exact date are required to update the series.",
            "Щоб оновити серію, потрібні поточне ім’я й точна дата.",
          )}
        </p>
      )}
      {live && !live.editable && (
        <p>
          {t(
            "Edit this series in Google Calendar because it has special recurrence rules, guests or editing restrictions.",
            "Відредагуйте серію в Google Календарі через особливі правила повторення, гостей або обмеження редагування.",
          )}
        </p>
      )}
      {!connected && (
        <Button onClick={settings}>
          {t("Connect Google Calendar", "Підключити Google Календар")}
        </Button>
      )}
      {connected && !action && (
        <div className="calendar-controls calendar-actions">
          <Button
            variant="danger"
            disabled={!missing && !live?.editable}
            onClick={() => setAction("delete")}
          >
            <Trash2 aria-hidden />
            {missing
              ? t("Remove stale link…", "Прибрати застарілий зв’язок…")
              : t("Delete series…", "Видалити серію…")}
          </Button>
          {!missing && (
            <Button
              disabled={!live?.editable || !entry}
              onClick={() => setAction("update")}
            >
              {t("Update series…", "Оновити серію…")}
            </Button>
          )}
        </div>
      )}
      {action === "update" && entry && live?.editable && (
        <>
          <p>
            {t(
              "The entire series will use Korin’s name and date. Korin will replace or add the first two lines of the description as shown below. Other notes and reminders will stay the same.",
              "Ім’я й дата з Korin застосуються до всієї серії. Korin замінить або додасть перші два рядки опису, як показано нижче. Решта нотаток і нагадування збережуться.",
            )}
          </p>
          <SeriesNotes entry={entry} />
          <div className="calendar-controls calendar-confirm">
            <Button variant="outline" onClick={() => setAction(undefined)}>
              {t("Cancel", "Скасувати")}
            </Button>
            <Button
              onClick={() =>
                submit(() => calendar.update({ entry, series: live }))
              }
            >
              {t("Update entire series", "Оновити всю серію")}
            </Button>
          </div>
        </>
      )}
      {action === "delete" && (live === null || live?.editable) && (
        <>
          <p className="calendar-delete-note">
            {missing
              ? t(
                  "This series is already gone from Google Calendar. Remove its saved link from Korin?",
                  "Цієї серії вже немає в Google Календарі. Видалити збережений зв’язок із Korin?",
                )
              : t(
                  "Delete all past and future occurrences from Google Calendar and remove the link from Korin? The person’s record will stay in Korin.",
                  "Видалити всі минулі й майбутні події серії з Google Календаря та прибрати зв’язок у Korin? Запис про людину залишиться в Korin.",
                )}
          </p>
          <div className="calendar-controls calendar-confirm">
            <Button variant="outline" onClick={() => setAction(undefined)}>
              {t("Cancel", "Скасувати")}
            </Button>
            <Button
              variant="danger"
              onClick={() => submit(() => calendar.deleteSeries(link, live))}
            >
              {missing
                ? t("Remove stale link", "Прибрати застарілий зв’язок")
                : t("Delete entire series", "Видалити всю серію")}
            </Button>
          </div>
        </>
      )}
    </>
  );
}

export default function CalendarDialog({
  mode: initial,
  person,
  connected,
  close,
  saved,
}: {
  mode: Mode;
  person: Person;
  connected: boolean;
  close: () => void;
  saved: () => void;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
      saved();
    } catch (reason) {
      setError(
        errorText(
          reason,
          t,
          t(
            "Could not complete the request. Review the series and try again.",
            "Не вдалося виконати запит. Перевірте серію та повторіть спробу.",
          ),
        ),
      );
      setBusy(false);
    }
  }
  const title =
    mode.type === "settings"
      ? "Google Calendar"
      : mode.type === "review"
        ? calendarTitle(mode.kind)
        : label(
            mode.type === "add" ? mode.entry.kind : mode.link.entry.kind,
            t,
          );
  return (
    <Dialog
      className="calendar-dialog"
      title={title}
      busy={busy}
      onClose={close}
    >
      <div inert={busy} className="calendar-body">
        {mode.type === "settings" ? (
          <Settings
            connected={connected}
            result={mode.result}
            submit={submit}
            review={setMode}
          />
        ) : mode.type === "manage" ? (
          <Manage
            person={person}
            link={mode.link}
            connected={connected}
            submit={submit}
            settings={() => setMode({ type: "settings" })}
          />
        ) : (
          <CalendarReview
            kind={mode.type === "review" ? mode.kind : mode.entry.kind}
            entry={mode.type === "add" ? mode.entry : undefined}
            submit={submit}
          />
        )}
      </div>
      {busy && <p role="status">{t("Saving…", "Збереження…")}</p>}
      {error && (
        <p className="error-note" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
