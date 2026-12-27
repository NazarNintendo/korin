import type { Birthplace } from "./domain";

export type Coordinates = Pick<Birthplace, "latitude" | "longitude">;

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function parseCoordinates(text: string): Coordinates | undefined {
  const parts = text.split(",").map((part) => part.trim());
  if (parts.length !== 2 || !parts.every((part) => decimal.test(part))) return;
  const [latitude, longitude] = parts.map(Number);
  if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
    return { latitude, longitude };
  }
}

export function formatCoordinates({ latitude, longitude }: Coordinates) {
  return `${latitude}, ${longitude}`;
}

export function googleMapsUrl({ latitude, longitude }: Coordinates) {
  const query = encodeURIComponent(`${latitude},${longitude}`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}
