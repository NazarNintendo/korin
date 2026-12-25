import type { ELK, ElkNode } from "elkjs/lib/elk-api";
import {
  getSmoothStepPath,
  Position,
  type Node,
  type XYPosition,
} from "@xyflow/react";
import type { Graph, Relationship } from "./domain";
import { bridgeCrossings, type RoutedEdge } from "./line-bridges";
import { routeParentage } from "./parentage-layout";

export const CARD_WIDTH = 276;
export const CARD_HEIGHT = 106;
const CARD_GAP = 49;
const CARD_STRIDE = CARD_WIDTH + CARD_GAP;

type Group = { id: string; members: string[] };
type Pair = [string, string];
type LayoutEdge = Pick<Relationship, "id" | "source" | "target"> & {
  details: {
    type: Relationship["details"]["type"];
    kind?: Relationship["details"]["kind"];
  };
  ended?: boolean;
};
export type LayoutInput = {
  people: Pick<Graph["people"][number], "id">[];
  relationships: LayoutEdge[];
};
export type Layout = {
  positions: Record<string, XYPosition>;
  junctions: Node[];
  edges: RoutedEdge[];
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

function partnershipEdge(
  item: LayoutEdge,
  source: string,
  target: string,
  positions: Record<string, XYPosition>,
  offset: number,
  lane: number,
): RoutedEdge {
  const from = positions[source];
  const to = positions[target];
  const sourceX = from.x + CARD_WIDTH;
  const targetX = to.x;
  const sourceY = from.y + CARD_HEIGHT / 2;
  const targetY = to.y + CARD_HEIGHT / 2;
  let [path, x, y] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition: Position.Right,
    targetX,
    targetY,
    targetPosition: Position.Left,
    borderRadius: 3,
    offset: 14 + lane * 8,
  });
  if (sourceY === targetY && targetX > sourceX) {
    x = (sourceX + targetX) / 2;
    y = sourceY + offset;
    if (targetX - sourceX > CARD_GAP) {
      const left = from.x + CARD_WIDTH / 2;
      const right = to.x + CARD_WIDTH / 2;
      y = from.y - 22 - lane * 16;
      path = `M ${left},${from.y} V ${y} H ${right} V ${to.y}`;
    } else if (offset) {
      path = `M ${sourceX},${sourceY} L ${sourceX + 6},${y} H ${targetX - 6} L ${targetX},${targetY}`;
    }
  }
  const marriage = item.details.kind === "marriage";
  return {
    id: item.id,
    source,
    target,
    type: "partnership",
    data: { path, marriage, ended: item.ended, mark: { x, y } },
    sourceHandle: "right",
    targetHandle: "left",
    selectable: false,
    focusable: false,
    interactionWidth: 0,
    style: {
      stroke: "var(--partnership)",
      fill: "none",
      strokeWidth: 1.7,
      strokeDasharray: marriage ? undefined : "var(--relationship-dashes)",
    },
  };
}

function layoutNode({ id, members }: Group): ElkNode {
  const width = members.length * CARD_STRIDE - CARD_GAP;
  const node = { id, width, height: CARD_HEIGHT };
  if (members.length === 1) return node;

  const port = (id: string, x: number, side: "NORTH" | "SOUTH") => ({
    id,
    x,
    y: side === "NORTH" ? 0 : CARD_HEIGHT,
    width: 0,
    height: 0,
    layoutOptions: { "elk.port.side": side },
  });
  // Let ELK see which card each parentage link enters within the group.
  return {
    ...node,
    layoutOptions: { "elk.portConstraints": "FIXED_POS" },
    ports: [
      ...members.map((member, index) =>
        port(`${member}/in`, index * CARD_STRIDE + CARD_WIDTH / 2, "NORTH"),
      ),
      port(`${id}/out`, width / 2, "SOUTH"),
    ],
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
  const coParents = new Set<string>();
  const pairs: Pair[] = partners.map((item) => [item.source, item.target]);
  for (const links of parentsByChild.values()) {
    const people = [...new Set(links.map((item) => item.source))].sort();
    if (people.length < 2) continue;
    const key = people.join("/");
    if (!coParents.has(key)) {
      coParents.add(key);
      people.slice(1).forEach((id) => pairs.push([people[0], id]));
    }
  }
  const groups = groupPeople(ids, parents, pairs);
  const groupByPerson = new Map(
    groups.flatMap((group) => group.members.map((id) => [id, group] as const)),
  );
  const routes = new Map<
    string,
    { id: string; sources: string[]; targets: string[] }
  >();
  for (const item of parents) {
    const from = groupByPerson.get(item.source);
    const to = groupByPerson.get(item.target);
    if (!from || !to) continue;
    const source = from.members.length > 1 ? `${from.id}/out` : from.id;
    const target = to.members.length > 1 ? `${item.target}/in` : to.id;
    const key = `${source}->${target}`;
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
    children: groups.map(layoutNode),
    edges: [...routes.values()],
  };
  const result = await elk.layout(input);
  const positions: Record<string, XYPosition> = {};
  for (const group of groups) {
    const location = result.children?.find((item) => item.id === group.id);
    group.members.forEach((id, index) => {
      positions[id] = {
        x: (location?.x ?? 0) + index * CARD_STRIDE,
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
  const { edges, junctions } = routeParentage(
    positions,
    parentsByChild,
    focus,
    CARD_WIDTH,
    CARD_HEIGHT,
  );
  const unionCounts = new Map<string, number>();
  const unionTotals = new Map<string, number>();
  const unionKey = ({ source, target }: LayoutEdge) =>
    [source, target].sort().join("/");
  for (const item of partners) {
    const key = unionKey(item);
    unionTotals.set(key, (unionTotals.get(key) ?? 0) + 1);
  }
  for (const item of partners) {
    const leftFirst = positions[item.source].x <= positions[item.target].x;
    const source = leftFirst ? item.source : item.target;
    const target = leftFirst ? item.target : item.source;
    const key = unionKey(item);
    const count = unionCounts.get(key) ?? 0;
    unionCounts.set(key, count + 1);
    const offset = (count - (unionTotals.get(key)! - 1) / 2) * 16;
    edges.push(partnershipEdge(item, source, target, positions, offset, count));
  }
  return { positions, junctions, edges: bridgeCrossings(edges) };
}
