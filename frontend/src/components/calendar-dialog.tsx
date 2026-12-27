import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { errorText } from "../api-errors";
import {
  calendar,
  calendarEntry,
  calendarName,
  calendarTitle,
  label,
  seriesDate,
  seriesDateLine,
  type Link,
  type Mode,
  type Series,
} from "../calendar";
import { formatDate, type Person } from "../domain";
import { useLocale } from "../locale";
import { CalendarReview } from "./calendar-review";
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
  const [live, setLive] = useState<Series>();
  const [error, setError] = useState("");
  const [action, setAction] = useState<"unlink" | "update">();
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
  return (
    <>
      <div>
        <strong>Korin</strong>
        <p>
          {calendarName(person)} ·{" "}
          {formatDate(person[link.entry.kind], language)}
        </p>
      </div>
      <div>
        <strong>
          {calendarTitle(link.entry.kind)}
          {!live && t(" (last saved)", " (останній запис)")}
        </strong>
        <p>
          <a href={series.url} target="_blank" rel="noopener noreferrer">
            {series.title || t("Untitled", "Без назви")}{" "}
            <ExternalLink size={13} />
          </a>{" "}
          · {seriesDate(series, t)}
        </p>
      </div>
      {error && (
        <p role="alert" className="error-note">
          {error}
        </p>
      )}
      {connected && !live && !error && (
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
            "An exact date is required to update the series.",
            "Щоб оновити серію, потрібна точна дата.",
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
      {!action ? (
        <div className="calendar-controls">
          {connected && (
            <Button
              disabled={!live?.editable || !entry}
              onClick={() => setAction("update")}
            >
              {t("Update series…", "Оновити серію…")}
            </Button>
          )}
          <Button variant="outline" onClick={() => setAction("unlink")}>
            {t("Unlink…", "Від’єднати…")}
          </Button>
        </div>
      ) : (
        <>
          {action === "update" && entry ? (
            <>
              <p>
                {t(
                  "The entire Google Calendar series will use the name and date shown above in Korin.",
                  "Уся серія в Google Календарі використовуватиме ім’я й дату, показані вище в Korin.",
                )}
              </p>
              <p>
                {t(
                  "Korin replaces the date line in the event notes with the line below, or adds it at the top if it’s missing. Other notes and reminders are kept.",
                  "Korin замінить рядок із датою в описі події наведеним нижче або додасть його на початку, якщо рядка ще немає. Інші нотатки й нагадування збережуться.",
                )}
              </p>
              <p>
                <strong>{seriesDateLine(entry)}</strong>
              </p>
            </>
          ) : (
            <p>
              {t(
                "Remove only the link in Korin? The Google series will stay in place.",
                "Видалити лише зв’язок у Korin? Серія в Google залишиться.",
              )}
            </p>
          )}
          <div className="calendar-controls">
            <Button variant="outline" onClick={() => setAction(undefined)}>
              {t("Cancel", "Скасувати")}
            </Button>
            {action === "update" && entry && live ? (
              <Button
                onClick={() =>
                  submit(() => calendar.update({ entry, series: live }))
                }
              >
                {t("Update entire series", "Оновити всю серію")}
              </Button>
            ) : (
              <Button onClick={() => submit(() => calendar.unlink(link))}>
                {t("Unlink in Korin", "Від’єднати в Korin")}
              </Button>
            )}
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
