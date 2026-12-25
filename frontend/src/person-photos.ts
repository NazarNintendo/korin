import { useCallback, useSyncExternalStore } from "react";
import { api } from "./api";

type Photo = { src?: string; unavailable?: boolean };
type Entry = {
  photo?: Photo;
  load: AbortController;
  listeners: Set<() => void>;
};

const photos = new Map<string, Entry>();

export function photoDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function publish(entry: Entry, photo: Photo) {
  entry.photo = photo;
  entry.listeners.forEach((notify) => notify());
}

async function loadPhoto(id: string, entry: Entry) {
  const { signal } = entry.load;
  try {
    const blob = await api.personPhoto(id, signal);
    const src = blob ? await photoDataUrl(blob) : undefined;
    if (!signal.aborted) publish(entry, { src });
  } catch {
    if (!signal.aborted) publish(entry, { unavailable: true });
  }
}

function subscribe(id: string, notify: () => void) {
  const existing = photos.get(id);
  const entry = existing ?? {
    load: new AbortController(),
    listeners: new Set<() => void>(),
  };
  entry.listeners.add(notify);
  if (!existing) {
    photos.set(id, entry);
    void loadPhoto(id, entry);
  }
  return () => {
    entry.listeners.delete(notify);
    if (!entry.listeners.size) {
      entry.load.abort();
      photos.delete(id);
    }
  };
}

export function usePersonPhoto(id: string) {
  const subscribeToPhoto = useCallback(
    (notify: () => void) => subscribe(id, notify),
    [id],
  );
  return useSyncExternalStore(subscribeToPhoto, () => photos.get(id)?.photo);
}

export function updatePersonPhoto(id: string, src: string) {
  const entry = photos.get(id);
  if (!entry) return;
  entry.load.abort();
  publish(entry, { src });
}
