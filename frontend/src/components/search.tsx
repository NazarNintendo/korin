import { Search, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { api } from "../api";
import { lifeLabel, personLabel, type Person, type Sex } from "../domain";
import { useLocale } from "../locale";
import { sexMarkers } from "./person-markers";
import { Button } from "./ui/button";

function usePeople(query: string, sex?: Sex) {
  const [result, setResult] = useState<{
    query: string;
    sex?: Sex;
    people: Person[];
    error: boolean;
  }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void api
        .search(query, { sex, signal: controller.signal })
        .then((people) => {
          if (!controller.signal.aborted)
            setResult({ query, sex, people, error: false });
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setResult({ query, sex, people: [], error: true });
        });
    }, 180);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, sex, retry]);
  return {
    result: result?.query === query && result.sex === sex ? result : undefined,
    retry: () => {
      setResult(undefined);
      setRetry((number) => number + 1);
    },
  };
}

export function SearchResults({
  query,
  exclude = [],
  onPick,
  suggestions = false,
  sex,
}: {
  query: string;
  exclude?: string[];
  onPick: (person: Person) => void;
  suggestions?: boolean;
  sex?: Sex;
}) {
  const { language, t } = useLocale();
  const { result, retry } = usePeople(query, sex);
  if (!result)
    return suggestions ? null : (
      <p className="search-message" role="status">
        {t("Searching…", "Пошук…")}
      </p>
    );
  if (result.error)
    return (
      <div className="search-message" role="alert">
        {t("Search is unavailable.", "Пошук недоступний.")}{" "}
        <Button variant="outline" size="small" onClick={retry}>
          {t("Retry", "Повторити")}
        </Button>
      </div>
    );
  const people = result.people.filter((person) => !exclude.includes(person.id));
  if (!people.length)
    return suggestions ? null : (
      <p className="search-message">
        {t("No matching people.", "Осіб не знайдено.")}
      </p>
    );
  return (
    <div className={suggestions ? "matches suggestions" : "matches"}>
      {suggestions && (
        <p className="search-message">
          {t(
            "Possible matches. Select one to link the existing record.",
            "Можливі збіги. Виберіть запис, щоб додати його до дерева.",
          )}
        </p>
      )}
      <ul>
        {people.slice(0, suggestions ? 4 : 20).map((person) => (
          <li key={person.id}>
            <button
              type="button"
              className="search-result"
              onClick={() => onPick(person)}
            >
              <strong>{personLabel(person, t)}</strong>
              <span>
                {t(
                  sexMarkers[person.sex].label,
                  sexMarkers[person.sex].ukrainian,
                )}{" "}
                · {lifeLabel(person, language)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PersonPicker({
  label,
  exclude,
  value,
  onPick,
  sex,
}: {
  label: string;
  exclude?: string[];
  value?: Person;
  onPick: (value?: Person) => void;
  sex?: Sex;
}) {
  const { language, t } = useLocale();
  const id = useId();
  const [query, setQuery] = useState("");
  if (value)
    return (
      <div className="picker-selected">
        <div>
          <span>{label}</span>
          <strong>{personLabel(value, t)}</strong>
          <small>
            {t(sexMarkers[value.sex].label, sexMarkers[value.sex].ukrainian)} ·{" "}
            {lifeLabel(value, language)}
          </small>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t(
            `Clear ${label.toLowerCase()}`,
            "Скасувати вибір особи",
          )}
          onClick={() => {
            setQuery("");
            onPick();
          }}
        >
          <X />
        </Button>
      </div>
    );
  return (
    <div className="person-picker">
      <label className="field" htmlFor={id}>
        <span>{label}</span>
        <input
          id={id}
          value={query}
          placeholder={t("Search names", "Шукати за іменем")}
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <SearchResults
        query={query.trim()}
        exclude={exclude}
        onPick={onPick}
        sex={sex}
      />
    </div>
  );
}

export function ArchiveSearch({
  onPick,
}: {
  onPick: (person: Person) => void;
}) {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <div
      className="archive-search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <label className="search-input">
        <Search size={19} />
        <input
          type="search"
          aria-label={t("Search people", "Пошук людей")}
          placeholder={t("Search people", "Пошук людей")}
          value={query}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
        />
      </label>
      {open && query.trim() && (
        <div className="archive-results">
          <SearchResults
            query={query.trim()}
            onPick={(person) => {
              setOpen(false);
              setQuery("");
              onPick(person);
            }}
          />
        </div>
      )}
    </div>
  );
}
