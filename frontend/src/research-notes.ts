export function localDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function validSourceLink(value: string) {
  // Keep the original spelling of international archive links.
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  return Boolean(
    authority &&
    !authority.includes("@") &&
    !/[\\\s]/.test(value) &&
    URL.canParse(value),
  );
}
