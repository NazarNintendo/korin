import type { Graph, Person } from "./domain";
import { english } from "./locale";

type Kin = { person: Person; labels: string[] };

export function visibleKin(graph: Graph, focus: string, t = english): Kin[] {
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
      add(grandchild, t("Grandchild", "Онук або онука"));
  }
  const directParents = parents.get(focus) ?? new Set<string>();
  const siblings = new Set<string>();
  for (const parent of directParents) {
    for (const sibling of children.get(parent) ?? []) {
      if (sibling === focus) continue;
      siblings.add(sibling);
      add(sibling, t("Sibling", "Брат або сестра"));
      for (const child of children.get(sibling) ?? [])
        add(child, t("Sibling’s child", "Дитина брата чи сестри"));
    }
  }
  for (const parent of directParents) {
    for (const grandparent of parents.get(parent) ?? []) {
      add(grandparent, t("Grandparent", "Дідусь або бабуся"));
      for (const relative of children.get(grandparent) ?? []) {
        if (directParents.has(relative)) continue;
        add(
          relative,
          t("Parent’s sibling", "Брат або сестра когось із батьків"),
        );
        for (const cousin of children.get(relative) ?? []) {
          if (!siblings.has(cousin))
            add(cousin, t("Cousin", "Двоюрідний брат або сестра"));
        }
      }
    }
  }
  return graph.people.flatMap((person) => {
    const found = labels.get(person.id);
    return found ? [{ person, labels: [...found] }] : [];
  });
}
