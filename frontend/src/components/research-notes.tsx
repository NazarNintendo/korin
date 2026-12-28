import { ExternalLink, Plus } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { api } from "../api";
import { errorText } from "../api-errors";
import { dateText } from "../calendar";
import { personLabel, type Person, type ResearchNote } from "../domain";
import { useLocale } from "../locale";
import { localDate, validSourceLink } from "../research-notes";
import { Field } from "./fields";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

function NewResearchNote({
  person,
  onClose,
  onSave,
}: {
  person: Person;
  onClose: () => void;
  onSave: (note: ResearchNote) => void;
}) {
  const { t } = useLocale();
  const formId = useId();
  const [today] = useState(() => localDate(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const note = {
      archive_reference: field("archive_reference"),
      source_url: field("source_url") || null,
      finding: field("finding"),
      researched_on: field("researched_on"),
    };
    if (!note.archive_reference || !note.finding) {
      setError(
        t(
          "Enter an archive reference and a finding.",
          "Укажіть архівне посилання та результат дослідження.",
        ),
      );
      return;
    }
    if (note.source_url && !validSourceLink(note.source_url)) {
      setError(
        t(
          "Enter an HTTP or HTTPS link without a username or password.",
          "Укажіть HTTP- або HTTPS-посилання без імені користувача й пароля.",
        ),
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      onSave(await api.addResearchNote(person.id, note));
    } catch (reason) {
      setError(
        errorText(
          reason,
          t,
          t("Could not save the note.", "Не вдалося зберегти нотатку."),
        ),
      );
      setBusy(false);
    }
  }

  const name = personLabel(person, t);
  return (
    <Dialog
      title={t("Add research note", "Додати нотатку")}
      description={t(
        `Private note for ${name}. Saved notes cannot be edited or deleted.`,
        `Приватна нотатка до запису «${name}». Збережені нотатки неможливо змінити чи видалити.`,
      )}
      busy={busy}
      onClose={onClose}
    >
      <form
        id={formId}
        className="editor-form"
        autoComplete="off"
        onSubmit={(event) => void save(event)}
      >
        <fieldset disabled={busy} className="editor-fields">
          <Field label={t("Archive reference", "Архівне посилання")}>
            <textarea
              name="archive_reference"
              rows={2}
              maxLength={1000}
              required
              placeholder={t(
                "Archive, collection, volume, page or entry",
                "Архів, фонд, опис, справа, аркуш або запис",
              )}
            />
          </Field>
          <Field
            label={t(
              "Source link (optional)",
              "Посилання на джерело (необов’язково)",
            )}
          >
            <input
              name="source_url"
              inputMode="url"
              spellCheck={false}
              placeholder="https://"
            />
          </Field>
          <Field label={t("Finding", "Результат дослідження")}>
            <textarea name="finding" rows={6} required maxLength={12000} />
          </Field>
          <Field label={t("Research date", "Дата дослідження")}>
            <input
              type="date"
              name="researched_on"
              required
              defaultValue={today}
              max="9999-12-31"
            />
          </Field>
          {error && (
            <p className="error-note" role="alert">
              {error}
            </p>
          )}
        </fieldset>
      </form>
      <footer className="dialog-actions">
        <Button variant="outline" disabled={busy} onClick={onClose}>
          {t("Cancel", "Скасувати")}
        </Button>
        <Button type="submit" form={formId} disabled={busy}>
          {busy
            ? t("Saving…", "Збереження…")
            : t("Save note", "Зберегти нотатку")}
        </Button>
      </footer>
    </Dialog>
  );
}

export function ResearchNotes({ person }: { person: Person }) {
  const { t } = useLocale();
  const [notes, setNotes] = useState<ResearchNote[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);
  const [latest, setLatest] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void api
      .researchNotes(person.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setNotes(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [person.id, attempt]);

  function saved(note: ResearchNote) {
    setAdding(false);
    setLatest(note.id);
    setNotes((current) =>
      [note, ...(current ?? [])].sort(
        (a, b) =>
          b.researched_on.localeCompare(a.researched_on) ||
          a.id.localeCompare(b.id),
      ),
    );
  }

  const title = t("Research notes", "Нотатки дослідження");
  const add = t("Add research note", "Додати нотатку");
  return (
    <section className="research-notes" aria-label={title}>
      <div className="research-heading">
        <h3 className="section-label">
          {title}
          {notes && ` (${notes.length})`}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          aria-label={add}
          title={add}
          disabled={!notes}
          onClick={() => setAdding(true)}
        >
          <Plus />
        </Button>
      </div>
      {failed && (
        <p className="error-note" role="alert">
          {t("Could not load notes.", "Не вдалося завантажити нотатки.")}{" "}
          <Button
            variant="outline"
            size="small"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {t("Retry", "Повторити")}
          </Button>
        </p>
      )}
      {notes?.map((note) => (
        <details key={note.id} open={latest === note.id}>
          <summary>
            <time dateTime={note.researched_on}>
              {dateText(note.researched_on)}
            </time>
            {" · "}
            {note.archive_reference}
          </summary>
          <p>{note.finding}</p>
          {note.source_url && validSourceLink(note.source_url) && (
            <a
              href={note.source_url}
              target="_blank"
              rel="noopener noreferrer"
              title={note.source_url}
            >
              {t("Open source", "Відкрити джерело")}{" "}
              <ExternalLink size={14} aria-hidden />
            </a>
          )}
        </details>
      ))}
      {adding && (
        <NewResearchNote
          person={person}
          onClose={() => setAdding(false)}
          onSave={saved}
        />
      )}
    </section>
  );
}
