export type Point = {
  year: number;
  month?: number | null;
  day?: number | null;
};

export type DateValue = {
  qualifier: "unknown" | "exact" | "circa" | "before" | "after" | "range";
  start?: Point | null;
  end?: Point | null;
};

export type PersonFields = {
  given_name: string | null;
  patronymic: string | null;
  surname: string | null;
  birth_surname: string | null;
  aliases: string[];
  birth: DateValue;
  death: DateValue;
  life_status: "living" | "deceased" | "unknown";
};

export type Person = PersonFields & { id: string };

export type ParentDetails = {
  type: "parent";
  kind: "unspecified" | "biological" | "adoptive";
  role: "unspecified" | "father" | "mother";
};

export type PartnerDetails = {
  type: "partner";
  kind: "unspecified" | "marriage" | "partnership";
  start: DateValue;
  end: DateValue;
};

export type Details = ParentDetails | PartnerDetails;
export type Relationship = {
  id: string;
  source: string;
  target: string;
  details: Details;
};
export type View = "ancestors" | "descendants" | "extended";
export type Graph = {
  people: Person[];
  relationships: Relationship[];
  more: string[];
  limited: boolean;
};
export type RelativeAction =
  | "father"
  | "mother"
  | "parent"
  | "child"
  | "sibling"
  | "partner";
export type SharedParent = { id: string; details: ParentDetails };
export type RelativeInput = {
  action: "parent" | "child" | "sibling" | "partner";
  person?: PersonFields;
  existing_id?: string;
  details?: Details;
  second_parent?: SharedParent;
  shared_parents?: SharedParent[];
};

export const unknownDate: DateValue = { qualifier: "unknown" };
export const parentDetails: ParentDetails = {
  type: "parent",
  kind: "unspecified",
  role: "unspecified",
};
export const partnerDetails: PartnerDetails = {
  type: "partner",
  kind: "unspecified",
  start: unknownDate,
  end: unknownDate,
};
export const emptyPerson: PersonFields = {
  given_name: null,
  patronymic: null,
  surname: null,
  birth_surname: null,
  aliases: [],
  birth: unknownDate,
  death: unknownDate,
  life_status: "unknown",
};

export function personName(person: PersonFields): string {
  return (
    [person.given_name, person.patronymic, person.surname]
      .filter(Boolean)
      .join(" ") ||
    person.birth_surname ||
    person.aliases[0] ||
    "Unnamed person"
  );
}

export function initials(person: Person): string {
  return (
    [person.given_name, person.surname]
      .filter(Boolean)
      .map((word) => word?.[0])
      .join("") || personName(person).slice(0, 1)
  );
}

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatPoint(point: Point): string {
  if (point.month && point.day) {
    return [point.day, point.month, point.year]
      .map((part) => String(part).padStart(2, "0"))
      .join(".");
  }
  return point.month
    ? `${months[point.month - 1]} ${point.year}`
    : String(point.year);
}

export function formatDate(date: DateValue): string {
  if (date.qualifier === "unknown" || !date.start) return "Unknown";
  const label = formatPoint(date.start);
  if (date.qualifier === "exact") return label;
  if (date.qualifier === "range" && date.end)
    return `${label}–${formatPoint(date.end)}`;
  return `${date.qualifier} ${label}`;
}

export function lifeLabel(person: PersonFields): string {
  if (person.birth.qualifier === "unknown") {
    if (person.death.qualifier !== "unknown")
      return `d. ${formatDate(person.death)}`;
    return person.life_status === "unknown"
      ? "Dates unknown"
      : person.life_status === "living"
        ? "Living"
        : "Deceased";
  }
  if (person.death.qualifier !== "unknown")
    return `${formatDate(person.birth)} – ${formatDate(person.death)}`;
  return `b. ${formatDate(person.birth)}`;
}

export function relationshipLabel(
  edge: Relationship,
  personId: string,
): string {
  if (edge.details.type === "partner") {
    return edge.details.kind === "marriage" ? "Spouse" : "Partner";
  }
  const prefix = edge.details.kind === "adoptive" ? "Adoptive " : "";
  if (edge.source === personId) return prefix ? "Adopted child" : "Child";
  const role =
    edge.details.role === "unspecified" ? "parent" : edge.details.role;
  return prefix ? prefix + role : role[0].toUpperCase() + role.slice(1);
}
