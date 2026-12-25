import type { Edge, XYPosition } from "@xyflow/react";

export type RelationshipRoute = {
  path: string;
  adoptive?: boolean;
  marriage?: boolean;
  ended?: boolean;
  mark?: XYPosition;
};

export type RoutedEdge = Edge<RelationshipRoute, "parentage" | "partnership">;

type Segment = { start: number; end: number; axis: number; command: number };
type Bridge = { x: number; radius: number };
type Horizontal = Segment & { bridges: Bridge[] };
type Vertical = Segment & { gaps: [number, number][] };

const bridgeRadius = 7;
const gapRadius = 3;

function readRoute(path: string) {
  const commands: string[] = [];
  const horizontal: Horizontal[] = [];
  const vertical: Vertical[] = [];
  let x = 0;
  let y = 0;
  // These are the absolute commands emitted by the orthogonal and smoothstep routes.
  for (const [original, kind, coordinates] of path.matchAll(
    /([MLHVQ])([^MLHVQ]*)/g,
  )) {
    const values = coordinates
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const endX = kind === "V" ? x : kind === "H" ? values[0] : values.at(-2)!;
    const endY = kind === "H" ? y : kind === "V" ? values[0] : values.at(-1)!;
    const command = commands.push(original) - 1;
    if (kind !== "M" && kind !== "Q") {
      if (y === endY && x !== endX)
        horizontal.push({ start: x, end: endX, axis: y, command, bridges: [] });
      if (x === endX && y !== endY)
        vertical.push({ start: y, end: endY, axis: x, command, gaps: [] });
    }
    x = endX;
    y = endY;
  }
  return { commands, horizontal, vertical };
}

function drawBridges({ start, end, axis: y, bridges }: Horizontal) {
  const direction = Math.sign(end - start);
  const sweep = direction > 0 ? 1 : 0;
  const ordered = direction > 0 ? bridges : [...bridges].reverse();
  return (
    ordered
      .map(
        ({ x, radius }) =>
          `L ${x - direction * radius},${y} A ${radius},${radius} 0 0 ${sweep} ${x + direction * radius},${y} `,
      )
      .join("") + `L ${end},${y} `
  );
}

function drawGaps({ start, end, axis: x, gaps }: Vertical) {
  const direction = Math.sign(end - start);
  const ordered =
    direction > 0
      ? gaps.sort(([a], [b]) => a - b)
      : gaps.map(([top, bottom]) => [bottom, top]).sort(([a], [b]) => b - a);
  let current = start;
  let path = "";
  for (const [from, to] of ordered) {
    if ((to - current) * direction <= 0) continue;
    if ((from - current) * direction > 0) path += `L ${x},${from} `;
    path += `M ${x},${to} `;
    current = to;
  }
  return path + `L ${x},${end} `;
}

export function bridgeCrossings(edges: RoutedEdge[]): RoutedEdge[] {
  const routes = edges.map((edge) => readRoute(edge.data?.path ?? ""));
  const vertical = routes.flatMap((route) => route.vertical);
  const ends = new Set(
    vertical.flatMap(({ axis, start, end }) => [
      `${axis},${start}`,
      `${axis},${end}`,
    ]),
  );
  for (const horizontal of routes.flatMap((route) => route.horizontal)) {
    const y = horizontal.axis;
    const left = Math.min(horizontal.start, horizontal.end);
    const right = Math.max(horizontal.start, horizontal.end);
    const crossings = new Map<number, Vertical[]>();
    for (const stem of vertical) {
      const x = stem.axis;
      if (x <= left || x >= right || ends.has(`${x},${y}`)) continue;
      if (
        y <= Math.min(stem.start, stem.end) ||
        y >= Math.max(stem.start, stem.end)
      )
        continue;
      const stems = crossings.get(x) ?? [];
      stems.push(stem);
      crossings.set(x, stems);
    }
    const centers = [...crossings.keys()].sort((a, b) => a - b);
    centers.forEach((x, index) => {
      const stems = crossings.get(x)!;
      const radius = Math.min(
        bridgeRadius,
        x - left,
        right - x,
        (x - (centers[index - 1] ?? -Infinity)) / 2,
        ((centers[index + 1] ?? Infinity) - x) / 2,
        ...stems.map((stem) => y - Math.min(stem.start, stem.end) - gapRadius),
      );
      if (radius <= gapRadius) return;
      horizontal.bridges.push({ x, radius });
      for (const stem of stems)
        stem.gaps.push([y - radius - gapRadius, y - radius + gapRadius]);
    });
  }

  return edges.map((edge, index) => {
    const { commands, horizontal, vertical } = routes[index];
    for (const segment of horizontal)
      if (segment.bridges.length)
        commands[segment.command] = drawBridges(segment);
    for (const segment of vertical)
      if (segment.gaps.length) commands[segment.command] = drawGaps(segment);
    return { ...edge, data: { ...edge.data, path: commands.join("") } };
  });
}
