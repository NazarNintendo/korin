import type {
  Details,
  Graph,
  Person,
  PersonFields,
  Relationship,
  RelativeInput,
  View,
} from "./domain";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const issues = error?.issues?.map(
      (issue: { field: string; message: string }) =>
        [
          issue.field.replaceAll("_", " ").replaceAll(".", " · "),
          issue.message.replace(/^Value error, /, ""),
        ]
          .filter(Boolean)
          .join(" — "),
    );
    throw new Error(
      issues?.join("\n") ||
        error?.message ||
        "The archive could not be reached. Try again.",
    );
  }
  return response.status === 204 ? (undefined as T) : await response.json();
}

function write<T>(path: string, method: "POST" | "PUT", payload: unknown) {
  return request<T>(path, { method, body: JSON.stringify(payload) });
}

export const api = {
  home: () => request<{ id: string | null }>("/home"),
  createHome: (person: PersonFields) => write<Person>("/home", "POST", person),
  setHome: (id: string) =>
    request<{ id: string }>(`/home/${id}`, { method: "PUT" }),
  search: (text: string, signal?: AbortSignal) =>
    request<Person[]>(`/people?${new URLSearchParams({ q: text })}`, {
      signal,
    }),
  editPerson: (id: string, person: PersonFields) =>
    write<Person>(`/people/${id}`, "PUT", person),
  relationships: (id: string, signal?: AbortSignal) =>
    request<Graph>(`/people/${id}/relationships`, { signal }),
  addRelative: (id: string, input: RelativeInput) =>
    write<{ person: Person; relationships: Relationship[] }>(
      `/people/${id}/relatives`,
      "POST",
      input,
    ),
  editRelationship: (id: string, details: Details) =>
    write<Relationship>(`/relationships/${id}`, "PUT", details),
  unlink: (id: string) =>
    request<void>(`/relationships/${id}`, { method: "DELETE" }),
  graph: (
    id: string,
    view: View,
    depth: number,
    blocked: string[],
    expanded: string[],
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams({ view, depth: String(depth) });
    blocked.forEach((person) => params.append("blocked", person));
    expanded.forEach((person) => params.append("expanded", person));
    return request<Graph>(`/graph/${id}?${params}`, { signal });
  },
};
