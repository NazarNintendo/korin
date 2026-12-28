import type {
  ArchiveStats,
  Details,
  Graph,
  Person,
  PersonFields,
  Relationship,
  RelativeInput,
  ResearchNote,
  ResearchNoteFields,
  Sex,
  TreeGraph,
  View,
} from "./domain";
import { ApiError } from "./api-errors";

async function archiveResponse(path: string, options: RequestInit = {}) {
  const response = await fetch(`/api${path}`, options).catch(
    (reason: unknown) => {
      if (options.signal?.aborted) throw reason;
      throw new ApiError();
    },
  );
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(error?.message, error?.issues);
  }
  return response;
}

export async function request<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await archiveResponse(path, options);
  return response.status === 204 ? (undefined as T) : await response.json();
}

function write<T>(path: string, method: "POST" | "PUT", payload: unknown) {
  return request<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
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
  researchNotes: (id: string, signal: AbortSignal) =>
    request<ResearchNote[]>(`/people/${id}/research-notes`, {
      signal,
      cache: "no-store",
    }),
  addResearchNote: (id: string, note: ResearchNoteFields) =>
    write<ResearchNote>(`/people/${id}/research-notes`, "POST", note),
  personPhoto: async (id: string, signal: AbortSignal) => {
    const response = await archiveResponse(`/people/${id}/photo`, { signal });
    return response.status === 204 ? null : await response.blob();
  },
  replacePhoto: (id: string, photo: Blob) =>
    request<void>(`/people/${id}/photo`, {
      method: "PUT",
      headers: { "Content-Type": photo.type },
      body: photo,
    }),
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
