import { Search, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { api } from "../api";
import { lifeLabel, personName, type Person } from "../domain";
import { Button } from "./ui/button";

function usePeople(query: string | null) {
  const [result, setResult] = useState<{
    query: string;
    people: Person[];
    error: boolean;
  }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void api
        .search(query, controller.signal)
        .then((people) => setResult({ query, people, error: false }))
        .catch(() => {
          if (!controller.signal.aborted)
            setResult({ query, people: [], error: true });
        });
    }, 180);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, retry]);
  return {
    result: result?.query === query ? result : undefined,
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
}: {
  query: string;
  exclude?: string[];
  onPick: (person: Person) => void;
  suggestions?: boolean;
}) {
  const { result, retry } = usePeople(query);
  if (!result)
    return suggestions ? null : (
      <p className="search-message" role="status">
        Searching…
      </p>
    );
  if (result.error)
    return (
      <div className="search-message" role="alert">
        Search is unavailable.{" "}
        <Button variant="outline" size="small" onClick={retry}>
          Retry
        </Button>
      </div>
    );
  const people = result.people.filter((person) => !exclude.includes(person.id));
  if (!people.length)
    return suggestions ? null : (
      <p className="search-message">No matching people.</p>
    );
  return (
    <div className={suggestions ? "matches suggestions" : "matches"}>
      {suggestions && (
        <p className="search-message">
          Possible matches. Select one to link the existing record.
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
              <strong>{personName(person)}</strong>
              <span>{lifeLabel(person)}</span>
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
}: {
  label: string;
  exclude?: string[];
  value?: Person;
  onPick: (value?: Person) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  if (value)
    return (
      <div className="picker-selected">
        <div>
          <span>{label}</span>
          <strong>{personName(value)}</strong>
          <small>{lifeLabel(value)}</small>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Clear ${label.toLowerCase()}`}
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
          placeholder="Search names"
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <SearchResults query={query.trim()} exclude={exclude} onPick={onPick} />
    </div>
  );
}

export function ArchiveSearch({
  onPick,
}: {
  onPick: (person: Person) => void;
}) {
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
          aria-label="Search people"
          placeholder="Search people"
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
