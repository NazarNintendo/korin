import { english, translation, type Language, type Translate } from "./locale";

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

export type Sex = "male" | "female";

export type PersonFields = {
  sex: Sex;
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
  action: RelativeAction;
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
  sex: "male",
  given_name: null,
  patronymic: null,
  surname: null,
  birth_surname: null,
  aliases: [],
  birth: unknownDate,
  death: unknownDate,
  life_status: "unknown",
};

export function parentRole(sex: Sex) {
  return sex === "female" ? "mother" : "father";
}

export function personName(person: PersonFields, t = english): string {
  return (
    [person.given_name, person.patronymic, person.surname]
      .filter(Boolean)
      .join(" ") ||
    person.birth_surname ||
    person.aliases[0] ||
    t("Unnamed person", "Особа без імені")
  );
}

export function initials(person: Person, t = english): string {
  return (
    [person.given_name, person.surname]
      .filter(Boolean)
      .map((word) => word?.[0])
      .join("") || personName(person, t).slice(0, 1)
  );
}

function monthNames(locale: string) {
  const format = new Intl.DateTimeFormat(locale, {
    month: "long",
    timeZone: "UTC",
  });
  return Array.from({ length: 12 }, (_, month) =>
    format.format(Date.UTC(2000, month)),
  );
}

const months = { en: monthNames("en"), uk: monthNames("uk") };

function formatPoint(point: Point, language: Language): string {
  if (point.month && point.day) {
    return [point.day, point.month, point.year]
      .map((part) => String(part).padStart(2, "0"))
      .join(".");
  }
  return point.month
    ? `${months[language][point.month - 1]} ${point.year}`
    : String(point.year);
}

export function formatDate(date: DateValue, language: Language = "en"): string {
  const t = translation[language];
  if (date.qualifier === "unknown" || !date.start)
    return t("Unknown", "Невідомо");
  const label = formatPoint(date.start, language);
  if (date.qualifier === "exact") return label;
  if (date.qualifier === "range" && date.end)
    return `${label}–${formatPoint(date.end, language)}`;
  const qualifier = {
    circa: t("circa", "близько"),
    before: t("before", "до"),
    after: t("after", "після"),
    range: "",
  }[date.qualifier];
  return `${qualifier} ${label}`;
}

export function lifeStatusLabel(
  status: PersonFields["life_status"],
  sex: Sex | undefined,
  t: Translate = english,
) {
  if (status === "unknown") return t("Unknown", "Невідомо");
  if (status === "living")
    return t("Living", sex === "female" ? "Жива" : "Живий");
  return t("Deceased", sex === "female" ? "Померла" : "Помер");
}

export function lifeLabel(
  person: PersonFields,
  language: Language = "en",
): string {
  const t = translation[language];
  if (person.birth.qualifier === "unknown") {
    if (person.death.qualifier !== "unknown")
      return `${t("d.", "пом.")} ${formatDate(person.death, language)}`;
    return person.life_status === "unknown"
      ? t("Dates unknown", "Дати невідомі")
      : lifeStatusLabel(person.life_status, person.sex, t);
  }
  if (person.death.qualifier !== "unknown")
    return `${formatDate(person.birth, language)} – ${formatDate(person.death, language)}`;
  return `${t("b.", "нар.")} ${formatDate(person.birth, language)}`;
}

export const parentRoleLabel = (role: ParentDetails["role"], t: Translate) =>
  role === "father"
    ? t("Father", "Батько")
    : role === "mother"
      ? t("Mother", "Мати")
      : t("Parent", "Один із батьків");

export function relationshipLabel(
  edge: Relationship,
  personId: string,
  t: Translate = english,
  otherSex?: Sex,
): string {
  if (edge.details.type === "partner") {
    return edge.details.kind === "marriage"
      ? t("Spouse", otherSex === "female" ? "Дружина" : "Чоловік")
      : t("Partner", otherSex === "female" ? "Партнерка" : "Партнер");
  }
  const adoptive = edge.details.kind === "adoptive";
  if (edge.source === personId)
    return adoptive
      ? t("Adopted child", "Усиновлена дитина")
      : t("Child", "Дитина");
  if (!adoptive) return parentRoleLabel(edge.details.role, t);
  return {
    father: t("Adoptive father", "Прийомний батько"),
    mother: t("Adoptive mother", "Прийомна мати"),
    unspecified: t("Adoptive parent", "Один із прийомних батьків"),
  }[edge.details.role];
}

export function relativeActionLabel(action: RelativeAction, t: Translate) {
  return {
    father: t("Add father", "Додати батька"),
    mother: t("Add mother", "Додати матір"),
    parent: t("Add parent", "Додати когось із батьків"),
    child: t("Add child", "Додати дитину"),
    sibling: t("Add sibling", "Додати брата чи сестру"),
    partner: t("Add partner", "Додати партнера чи партнерку"),
  }[action];
}
