import type { ELK, ElkNode } from "elkjs/lib/elk-api";
import type { Edge, Node, XYPosition } from "@xyflow/react";
import type { Graph, Relationship } from "./domain";

export const CARD_WIDTH = 276;
export const CARD_HEIGHT = 106;
const CARD_GAP = 49;
const parentColor = "#59704a";
const partnerColor = "#986c31";

type Group = { id: string; members: string[] };
type Pair = [string, string];
type LayoutEdge = Pick<Relationship, "id" | "source" | "target"> & {
  details: Pick<Relationship["details"], "type">;
};
export type LayoutInput = {
  people: Pick<Graph["people"][number], "id">[];
  relationships: LayoutEdge[];
};
export type Layout = {
  positions: Record<string, XYPosition>;
  junctions: Node[];
  edges: Edge[];
};

function groupPeople(
  ids: string[],
  parents: LayoutEdge[],
  pairs: Pair[],
): Group[] {
  const memberGroup = new Map(ids.map((id) => [id, id]));
  const members = new Map(ids.map((id) => [id, [id]]));
  const group = (id: string) => memberGroup.get(id) ?? id;

  function reaches(from: string, to: string, next: Map<string, Set<string>>) {
    const pending = [from];
    const seen = new Set<string>();
    for (const current of pending) {
      if (current === to) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      pending.push(...(next.get(current) ?? []));
    }
    return false;
  }

  for (const [left, right] of pairs) {
    const a = group(left);
    const b = group(right);
    if (a === b) continue;
    const next = new Map<string, Set<string>>();
    for (const edge of parents) {
      const source = group(edge.source);
      const children = next.get(source) ?? new Set<string>();
      children.add(group(edge.target));
      next.set(source, children);
    }
    if (reaches(a, b, next) || reaches(b, a, next)) continue;

    const first = members.get(a) ?? [left];
    const second = members.get(b) ?? [right];
    if (first[0] === left) first.reverse();
    if (second.at(-1) === right) second.reverse();
    for (const id of second) memberGroup.set(id, a);
    members.set(a, [...first, ...second]);
    members.delete(b);
  }
  return Array.from(members, ([id, people]) => ({ id, members: people }));
}

function edge(
  id: string,
  source: string,
  target: string,
  partner = false,
  offset = 0,
): Edge & { pathOptions: { borderRadius: number; offset: number } } {
  return {
    id,
    source,
    target,
    type: "smoothstep",
    selectable: false,
    focusable: false,
    interactionWidth: 0,
    pathOptions: { borderRadius: 3, offset: 14 + offset },
    style: {
      stroke: partner ? partnerColor : parentColor,
      strokeWidth: 1.7,
      strokeDasharray: partner ? "5 5" : undefined,
    },
    ariaLabel: partner ? "Partnership" : "Parentage",
  };
}

export async function layoutGraph(
  graph: LayoutInput,
  focus: string,
  elk: ELK,
): Promise<Layout> {
  const ids = graph.people.map((person) => person.id);
  const parents = graph.relationships.filter(
    (item) => item.details.type === "parent",
  );
  const partners = graph.relationships.filter(
    (item) => item.details.type === "partner",
  );
  const parentsByChild = new Map<string, LayoutEdge[]>();
  for (const item of parents) {
    const list = parentsByChild.get(item.target) ?? [];
    list.push(item);
    parentsByChild.set(item.target, list);
  }
  const coParents = new Map<
    string,
    { parents: string[]; children: string[] }
  >();
  const pairs: Pair[] = partners.map((item) => [item.source, item.target]);
  for (const [child, links] of parentsByChild) {
    const people = [...new Set(links.map((item) => item.source))].sort();
    if (people.length < 2) continue;
    const key = people.join("/");
    const family = coParents.get(key) ?? { parents: people, children: [] };
    family.children.push(child);
    if (!coParents.has(key)) {
      coParents.set(key, family);
      people.slice(1).forEach((id) => pairs.push([people[0], id]));
    }
  }
  const groups = groupPeople(ids, parents, pairs);
  const groupId = new Map(
    groups.flatMap((group) =>
      group.members.map((id) => [id, group.id] as const),
    ),
  );
  const routes = new Map<
    string,
    { id: string; sources: string[]; targets: string[] }
  >();
  for (const item of parents) {
    const source = groupId.get(item.source);
    const target = groupId.get(item.target);
    if (!source || !target) continue;
    const key = `${source}/${target}`;
    routes.set(key, { id: key, sources: [source], targets: [target] });
  }

  const input: ElkNode = {
    id: "korin-tree",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.spacing.nodeNode": "58",
      "elk.layered.spacing.nodeNodeBetweenLayers": "100",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.separateConnectedComponents": "false",
    },
    children: groups.map((group) => ({
      id: group.id,
      width: group.members.length * (CARD_WIDTH + CARD_GAP) - CARD_GAP,
      height: CARD_HEIGHT,
    })),
    edges: [...routes.values()],
  };
  const result = await elk.layout(input);
  const positions: Record<string, XYPosition> = {};
  for (const group of groups) {
    const location = result.children?.find((item) => item.id === group.id);
    group.members.forEach((id, index) => {
      positions[id] = {
        x: (location?.x ?? 0) + index * (CARD_WIDTH + CARD_GAP),
        y: location?.y ?? 0,
      };
    });
  }
  // Place leaf cards under their own parent group when they share a row.
  const nonLeaves = new Set(parents.map((item) => item.source));
  const leafRows = new Map<number, string[]>();
  for (const group of groups) {
    const [id] = group.members;
    if (
      group.members.length !== 1 ||
      nonLeaves.has(id) ||
      !parentsByChild.has(id)
    )
      continue;
    const y = positions[id].y;
    const row = leafRows.get(y) ?? [];
    row.push(id);
    leafRows.set(y, row);
  }
  function parentCenter(id: string) {
    const ids = [
      ...new Set(parentsByChild.get(id)?.map((item) => item.source)),
    ];
    return (
      ids.reduce((sum, parent) => sum + positions[parent].x, 0) / ids.length
    );
  }
  for (const row of leafRows.values()) {
    const columns = row.map((id) => positions[id].x).sort((a, b) => a - b);
    row.sort(
      (a, b) =>
        parentCenter(a) - parentCenter(b) || positions[a].x - positions[b].x,
    );
    row.forEach((id, index) => {
      positions[id].x = columns[index];
    });
  }
  const center = positions[focus];
  if (center) {
    for (const item of Object.values(positions)) {
      if (item === center) continue;
      item.x -= center.x;
      item.y -= center.y;
    }
    positions[focus] = { x: 0, y: 0 };
  }
  const edges: Edge[] = [];
  const unionCounts = new Map<string, number>();
  for (const item of partners) {
    const leftFirst = positions[item.source].x <= positions[item.target].x;
    const source = leftFirst ? item.source : item.target;
    const target = leftFirst ? item.target : item.source;
    const count = unionCounts.get(source + target) ?? 0;
    unionCounts.set(source + target, count + 1);
    edges.push({
      ...edge(item.id, source, target, true, count * 8),
      sourceHandle: "right",
      targetHandle: "left",
    });
  }
  const junctions: Node[] = [];
  const joined = new Set<string>();
  const lanes = new Map<number, number>();
  for (const [key, family] of coParents) {
    const childPoints = family.children.map((id) => positions[id]);
    const row = Math.min(...childPoints.map((point) => point.y));
    const lane = lanes.get(row) ?? 0;
    lanes.set(row, lane + 1);
    const y = row - 27 - (lane % 4) * 13;
    const x =
      childPoints.reduce((sum, point) => sum + point.x, 0) /
        childPoints.length +
      CARD_WIDTH / 2;
    const id = `junction/${key}`;
    junctions.push({
      id,
      type: "junction",
      data: {},
      position: { x: x - 3, y },
      width: 6,
      height: 6,
      selectable: false,
      focusable: false,
      draggable: false,
      domAttributes: { "aria-hidden": true },
    });
    family.parents.forEach((parent, index) => {
      edges.push(edge(`${id}/from/${parent}`, parent, id, false, index * 4));
    });
    for (const child of family.children) {
      joined.add(child);
      edges.push(edge(`${id}/to/${child}`, id, child));
    }
  }
  for (const [child, links] of parentsByChild) {
    if (joined.has(child)) continue;
    links.forEach((item, index) => {
      edges.push(edge(item.id, item.source, child, false, index * 6));
    });
  }
  return { positions, junctions, edges };
}
