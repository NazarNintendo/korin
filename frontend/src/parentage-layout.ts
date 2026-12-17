import type { Node, XYPosition } from "@xyflow/react";
import type { RoutedEdge } from "./line-bridges";

type Link = { id: string; source: string; target: string };
type Interval = [number, number];
type Lane = { gap: number; band: "parents" | "children"; index: number };
type Family = {
  parents: string[];
  children: string[];
  firstLinks: Map<string, Link>;
};

const junctionRadius = 3;
const spacing = 14;
const endClearance = 18;

function span(points: number[]): Interval {
  return [Math.min(...points), Math.max(...points)];
}

function nearestClearColumn(preferred: number, obstacles: Interval[]) {
  const clear = (x: number) =>
    obstacles.every(([left, right]) => x <= left || x >= right);
  if (clear(preferred)) return preferred;
  return obstacles
    .flat()
    .filter(clear)
    .reduce((best, x) =>
      Math.abs(x - preferred) < Math.abs(best - preferred) ? x : best,
    );
}

function line(ax: number, ay: number, bx: number, by: number) {
  return ax === bx && ay === by ? "" : `M ${ax},${ay} L ${bx},${by} `;
}

function parentEdge(
  id: string,
  source: string,
  target: string,
  path: string,
): RoutedEdge {
  return {
    id,
    source,
    target,
    data: { path },
    type: "parentage",
    selectable: false,
    focusable: false,
    interactionWidth: 0,
    style: {
      fill: "none",
      stroke: "var(--parentage)",
      strokeWidth: 1.7,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
  };
}

export function routeParentage(
  positions: Record<string, XYPosition>,
  parentsByChild: Map<string, Link[]>,
  focus: string,
  cardWidth: number,
  cardHeight: number,
): { edges: RoutedEdge[]; junctions: Node[] } {
  const rows = [...new Set(Object.values(positions).map(({ y }) => y))].sort(
    (a, b) => a - b,
  );
  const rowIndexes = new Map(rows.map((y, index) => [y, index]));
  const rowOf = new Map(
    Object.entries(positions).map(([id, point]) => [
      id,
      rowIndexes.get(point.y)!,
    ]),
  );
  const columns = rows.map((): number[] => []);
  for (const [id, row] of rowOf) columns[row].push(positions[id].x);
  const center = (id: string) => positions[id].x + cardWidth / 2;
  const families = new Map<string, Family>();
  const childColumns = rows.map(() => new Map<string, number>());
  for (const [child, links] of parentsByChild) {
    const parents = [...new Set(links.map(({ source }) => source))].sort();
    const row = rowOf.get(child)!;
    childColumns[row].set(child, center(child));
    const key = `${parents.join("/")}/row/${row}`;
    const family = families.get(key) ?? {
      parents,
      children: [],
      firstLinks: new Map<string, Link>(),
    };
    family.children.push(child);
    family.firstLinks.set(child, links[0]);
    families.set(key, family);
  }

  const gaps = rows.slice(1).map(() => ({
    parents: [] as Interval[][],
    children: [] as Interval[][],
    joints: [] as number[],
  }));
  function reserve(gap: number, band: Lane["band"], interval: Interval): Lane {
    const lanes = gaps[gap][band];
    let index = lanes.findIndex((lane) =>
      lane.every(
        ([left, right]) =>
          interval[1] + spacing < left || right + spacing < interval[0],
      ),
    );
    if (index < 0) index = lanes.push([]) - 1;
    lanes[index].push(interval);
    return { gap, band, index };
  }

  const longRoutes: { x: number; start: number; end: number }[] = [];
  function clearColumn(preferred: number, start: number, end: number) {
    const obstacles: Interval[] = columns
      .slice(start, end)
      .flatMap((row) =>
        row.map((x): Interval => [x - spacing, x + cardWidth + spacing]),
      );
    for (const route of longRoutes) {
      if (start < route.end && route.start < end)
        obstacles.push([route.x - spacing, route.x + spacing]);
    }
    const x = nearestClearColumn(preferred, obstacles);
    longRoutes.push({ x, start, end });
    return x;
  }

  function reserveJoint(preferred: number, gap: number, children: string[]) {
    const ownChildren = new Set(children);
    const columns = gaps[gap].joints;
    const occupied = columns.slice();
    // A shared column with another family can make separate stems look joined.
    for (const [child, x] of childColumns[gap + 1]) {
      if (!ownChildren.has(child)) occupied.push(x);
    }
    const x = nearestClearColumn(
      preferred,
      occupied.map((column) => [column - spacing, column + spacing]),
    );
    columns.push(x);
    return x;
  }

  const plans = [...families.values()].map(
    ({ parents, children, firstLinks }) => {
      const childRow = rowOf.get(children[0])!;
      const gap = childRow - 1;
      const parentCenters = parents.map(center);
      const [leftParent, rightParent] = span(parentCenters);
      const onlyChildX = center(children[0]);
      const preferredX =
        children.length === 1 &&
        onlyChildX >= leftParent &&
        onlyChildX <= rightParent
          ? onlyChildX
          : parentCenters.reduce((sum, x) => sum + x, 0) / parents.length;
      const multi = parents.length > 1;
      const jointX = multi
        ? reserveJoint(preferredX, gap, children)
        : preferredX;
      const inputs = parents.map((parent) => {
        const sourceRow = rowOf.get(parent)!;
        const startX = center(parent);
        if (sourceRow === gap) return { parent, x: startX };
        const x = clearColumn(jointX, sourceRow + 1, childRow);
        return {
          parent,
          x,
          exit: reserve(sourceRow, "parents", span([startX, x])),
        };
      });
      const parentSpan = span([jointX, ...inputs.map(({ x }) => x)]);
      const childSpan = span([
        jointX,
        ...children.map(center),
        ...(!multi ? inputs.map(({ x }) => x) : []),
      ]);
      const parentLane = multi
        ? reserve(gap, "parents", parentSpan)
        : undefined;
      const childLane = reserve(gap, "children", childSpan);
      return {
        parents,
        children,
        firstLinks,
        jointX,
        inputs,
        parentSpan,
        childSpan,
        parentLane,
        childLane,
      };
    },
  );

  // Keep the ELK row order, making room only where distinct routing lanes need it.
  const arranged = rows.slice();
  for (let row = 1; row < rows.length; row++) {
    const gap = gaps[row - 1];
    const lanes = gap.parents.length + gap.children.length;
    const needed = 2 * endClearance + Math.max(0, lanes - 1) * spacing;
    arranged[row] =
      arranged[row - 1] +
      Math.max(rows[row] - rows[row - 1], cardHeight + needed);
  }
  const origin = arranged[rowOf.get(focus) ?? 0] ?? 0;
  for (const [id, row] of rowOf) positions[id].y = arranged[row] - origin;

  function laneY({ gap, band, index }: Lane) {
    return band === "parents"
      ? arranged[gap] - origin + cardHeight + endClearance + index * spacing
      : arranged[gap + 1] -
          origin -
          endClearance -
          (gaps[gap].children.length - 1 - index) * spacing;
  }
  function stem(input: (typeof plans)[number]["inputs"][number], endY: number) {
    const { parent, x, exit } = input;
    const startX = center(parent);
    const startY = positions[parent].y + cardHeight;
    if (!exit) return line(x, startY, x, endY);
    const turnY = laneY(exit);
    return `M ${startX},${startY} V ${turnY} H ${x} V ${endY} `;
  }

  const edges: RoutedEdge[] = [];
  const junctions: Node[] = [];
  for (const plan of plans) {
    const {
      parents,
      children,
      firstLinks,
      jointX,
      inputs,
      parentSpan,
      childSpan,
      parentLane,
      childLane,
    } = plan;
    const bottomY = laneY(childLane);
    const lowerBar = line(childSpan[0], bottomY, childSpan[1], bottomY);
    const childStem = (id: string) =>
      line(center(id), bottomY, center(id), positions[id].y);
    if (!parentLane) {
      children.forEach((child, index) => {
        const path = index === 0 ? stem(inputs[0], bottomY) + lowerBar : "";
        edges.push(
          parentEdge(
            firstLinks.get(child)!.id,
            parents[0],
            child,
            path + childStem(child),
          ),
        );
      });
      continue;
    }
    const topY = laneY(parentLane);
    const jointY = (topY + bottomY) / 2;
    const base = `junction/${parents.join("/")}`;
    const id = junctions.some((node) => node.id === base)
      ? `${base}/row/${childLane.gap + 1}`
      : base;
    junctions.push({
      id,
      type: "junction",
      data: {},
      position: { x: jointX - junctionRadius, y: jointY - junctionRadius },
      width: 2 * junctionRadius,
      height: 2 * junctionRadius,
      selectable: false,
      focusable: false,
      draggable: false,
      domAttributes: { "aria-hidden": true },
    });
    const upper =
      line(parentSpan[0], topY, parentSpan[1], topY) +
      line(jointX, topY, jointX, jointY - junctionRadius);
    const lower =
      line(jointX, jointY + junctionRadius, jointX, bottomY) + lowerBar;
    inputs.forEach((input, index) => {
      edges.push(
        parentEdge(
          `${id}/from/${input.parent}`,
          input.parent,
          id,
          stem(input, topY) + (index === 0 ? upper : ""),
        ),
      );
    });
    children.forEach((child, index) => {
      edges.push(
        parentEdge(
          `${id}/to/${child}`,
          id,
          child,
          childStem(child) + (index === 0 ? lower : ""),
        ),
      );
    });
  }
  return { edges, junctions };
}
