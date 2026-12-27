import { request } from "./api";
import type { Person } from "./domain";
import type { Translate } from "./locale";

export type Kind = "birth" | "death";
export type Entry = {
  person_id: string;
  kind: Kind;
  name: string;
  day: string;
};
export type Series = {
  event_id: string;
  title: string;
  day: string | null;
  start: string;
  url: string;
  etag: string;
  editable: boolean;
};
export type Link = { entry: Entry; series: Series };
export type CalendarState = { connected: boolean; links: Link[] };
export type Review = {
  people: { entry: Entry; aliases: string[] }[];
  choices: {
    series: Series;
    matches: { person_id: string; reason: "strong" | "name" | "date" }[];
  }[];
};
export type Mode =
  | { type: "settings"; result?: string }
  | { type: "review"; kind: Kind }
  | { type: "add"; entry: Entry }
  | { type: "manage"; link: Link };

function call<T>(
  path: string,
  method = "GET",
  body?: unknown,
  headers?: Record<string, string>,
) {
  return request<T>(`/calendar${path}`, {
    method,
    headers: {
      "X-Korin-Calendar": "1",
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function selection({ entry, series }: Link) {
  return { entry, event_id: series.event_id, etag: series.etag };
}

export const calendar = {
  state: (id: string) => call<CalendarState>(`/people/${id}`),
  connect: (client_id: string, client_secret: string) =>
    call<{ url: string }>("/oauth", "POST", { client_id, client_secret }),
  disconnect: () => call<void>("/oauth", "DELETE"),
  review: (kind: Kind, id?: string) =>
    call<Review>(`/review/${kind}${id ? "?person_id=" + id : ""}`),
  link: (kind: Kind, links: Link[]) =>
    call<void>(`/link/${kind}`, "POST", links.map(selection)),
  create: (entry: Entry, creationId: string) =>
    call<void>("/create", "POST", entry, { "Creation-Id": creationId }),
  current: (entry: Entry) =>
    call<Series | null>(`/people/${entry.person_id}/${entry.kind}`),
  update: (link: Link) => call<void>("/update", "POST", selection(link)),
  deleteSeries: ({ entry, series }: Link, current: Series | null) =>
    call<void>(
      `/people/${entry.person_id}/${entry.kind}/${encodeURIComponent(series.event_id)}`,
      "DELETE",
      undefined,
      { "If-Match": current?.etag ?? "missing" },
    ),
};

export function calendarName(person: Person) {
  return [person.given_name, person.patronymic, person.surname]
    .filter(Boolean)
    .join(" ");
}

export function calendarEntry(person: Person, kind: Kind): Entry | undefined {
  const { qualifier, start } = person[kind];
  const name = calendarName(person);
  if (!name || qualifier !== "exact" || !start?.month || !start.day) return;
  const day = [
    String(start.year).padStart(4, "0"),
    String(start.month).padStart(2, "0"),
    String(start.day).padStart(2, "0"),
  ].join("-");
  return { person_id: person.id, name, day, kind };
}

export function label(kind: Kind, t: Translate) {
  return kind === "birth"
    ? t("Birthday", "День народження")
    : t("Death anniversary", "Річниця смерті");
}
export function calendarTitle(kind: Kind) {
  return kind === "birth" ? "Birthdays" : "Death Anniversaries";
}
export const dateText = (iso: string) => iso.split("-").reverse().join(".");
export function seriesDate(series: Series, t: Translate) {
  const annual = dateText(series.start).slice(0, 5);
  if (!series.day)
    return t(`${annual} · year unknown`, `${annual} · рік невідомий`);
  const original = dateText(series.day);
  return original.startsWith(annual)
    ? original
    : t(`${original} · repeats ${annual}`, `${original} · щороку ${annual}`);
}
export function changed(link: Link, entry?: Entry) {
  return (
    !entry ||
    entry.day !== link.entry.day ||
    entry.name !== link.series.title ||
    entry.day.slice(5) !== link.series.start.slice(5) ||
    (link.series.day !== null && link.series.day !== entry.day)
  );
}
