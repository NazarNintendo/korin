import type {
  ArchiveStats,
  Details,
  Graph,
  Person,
  PersonFields,
  Relationship,
  RelativeInput,
  Sex,
  TreeGraph,
  View,
} from "./domain";
import { ApiError } from "./api-errors";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
  }).catch((reason: unknown) => {
    if (options.signal?.aborted) throw reason;
    throw new ApiError();
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(error?.message, error?.issues);
  }
  return response.status === 204 ? (undefined as T) : await response.json();
}

function write<T>(path: string, method: "POST" | "PUT", payload: unknown) {
  return request<T>(path, { method, body: JSON.stringify(payload) });
}

export const api = {
  home: () => request<{ id: string | null }>("/home"),
  stats: () => request<ArchiveStats>("/stats"),
  createHome: (person: PersonFields) => write<Person>("/home", "POST", person),
  setHome: (id: string) =>
    request<{ id: string }>(`/home/${id}`, { method: "PUT" }),
  search: (
    text: string,
    { sex, signal }: { sex?: Sex; signal?: AbortSignal } = {},
  ) => {
    const params = new URLSearchParams({ q: text });
    if (sex) params.set("sex", sex);
    return request<Person[]>(`/people?${params}`, { signal });
  },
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
    return request<TreeGraph>(`/graph/${id}?${params}`, { signal });
  },
};
