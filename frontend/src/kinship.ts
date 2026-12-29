import { personName, type DateValue, type Graph, type Person } from "./domain";
import { english, type Translate } from "./locale";

type Kin = { person: Person; labels: string[] };

const alphabet = new Intl.Collator("uk");

function byDate(a: DateValue, b: DateValue) {
  if (!a.start || !b.start) return Number(!a.start) - Number(!b.start);
  return (
    a.start.year - b.start.year ||
    (a.start.month ?? 0) - (b.start.month ?? 0) ||
    (a.start.day ?? 0) - (b.start.day ?? 0)
  );
}

function byName(a: Person, b: Person, t: Translate) {
  return (
    alphabet.compare(personName(a, t), personName(b, t)) ||
    a.id.localeCompare(b.id)
  );
}

export function directRelationships(
  detail: Graph,
  selected: string,
  t = english,
) {
  const people = new Map(detail.people.map((person) => [person.id, person]));
  return detail.relationships
    .flatMap((edge) => {
      const other = people.get(
        edge.source === selected ? edge.target : edge.source,
      );
      if (!other) return [];
      const { details } = edge;
      const group =
        details.type === "partner" ? 1 : edge.target === selected ? 0 : 2;
      const date = details.type === "partner" ? details.start : other.birth;
      return [{ edge, other, group, date }];
    })
    .sort(
      (a, b) =>
        a.group - b.group ||
        byDate(a.date, b.date) ||
        byName(a.other, b.other, t) ||
        a.edge.id.localeCompare(b.edge.id),
    );
}

export function visibleKin(graph: Graph, focus: string, t = english): Kin[] {
  const roles = {
    grandparent: t("Grandparent", "Дідусь або бабуся"),
    parentsSibling: t("Parent’s sibling", "Брат або сестра когось із батьків"),
    sibling: t("Sibling", "Брат або сестра"),
    cousin: t("Cousin", "Двоюрідний брат або сестра"),
    siblingsChild: t("Sibling’s child", "Дитина брата чи сестри"),
    grandchild: t("Grandchild", "Онук або онука"),
  };
  const order = Object.values(roles);
  const parents = new Map<string, Set<string>>();
  const children = new Map<string, Set<string>>();
  for (const relationship of graph.relationships) {
    if (relationship.details.type !== "parent") continue;
    const { source, target } = relationship;
    if (!parents.has(target)) parents.set(target, new Set());
    if (!children.has(source)) children.set(source, new Set());
    parents.get(target)?.add(source);
    children.get(source)?.add(target);
  }
  const labels = new Map<string, Set<string>>();
  function add(id: string, label: string) {
    if (id === focus) return;
    if (!labels.has(id)) labels.set(id, new Set());
    labels.get(id)?.add(label);
  }
  for (const child of children.get(focus) ?? []) {
    for (const grandchild of children.get(child) ?? [])
      add(grandchild, roles.grandchild);
  }
  const directParents = parents.get(focus) ?? new Set<string>();
  const siblings = new Set<string>();
  for (const parent of directParents) {
    for (const sibling of children.get(parent) ?? []) {
      if (sibling === focus) continue;
      siblings.add(sibling);
      add(sibling, roles.sibling);
      for (const child of children.get(sibling) ?? [])
        add(child, roles.siblingsChild);
    }
  }
  for (const parent of directParents) {
    for (const grandparent of parents.get(parent) ?? []) {
      add(grandparent, roles.grandparent);
      for (const relative of children.get(grandparent) ?? []) {
        if (directParents.has(relative)) continue;
        add(relative, roles.parentsSibling);
        for (const cousin of children.get(relative) ?? []) {
          if (!siblings.has(cousin)) add(cousin, roles.cousin);
        }
      }
    }
  }
  return graph.people
    .flatMap((person) => {
      const found = labels.get(person.id);
      return found
        ? [{ person, labels: order.filter((label) => found.has(label)) }]
        : [];
    })
    .sort(
      (a, b) =>
        order.indexOf(a.labels[0]) - order.indexOf(b.labels[0]) ||
        byDate(a.person.birth, b.person.birth) ||
        byName(a.person, b.person, t),
    );
}
