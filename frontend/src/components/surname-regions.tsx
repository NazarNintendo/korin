import { useStore, type Rect, type XYPosition } from "@xyflow/react";
import { useId, useMemo } from "react";
import { CARD_HEIGHT, CARD_WIDTH } from "../layout";
import type { SurnameGroup } from "../surname-map";

const margin = 12;

function intersects(a: Rect, b: Rect) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function corridor(a: Rect, b: Rect): Rect | undefined {
  if (a.y === b.y) {
    const [left, right] = a.x <= b.x ? [a, b] : [b, a];
    const edge = left.x + left.width;
    const gap = right.x - edge;
    if (gap < 0 || gap > 110) return;
    return {
      x: edge - 5,
      y: left.y + 23,
      width: gap + 10,
      height: left.height - 46,
    };
  }

  const [top, bottom] = a.y <= b.y ? [a, b] : [b, a];
  const edge = top.y + top.height;
  const gap = bottom.y - edge;
  const start = Math.max(top.x, bottom.x);
  const end = Math.min(top.x + top.width, bottom.x + bottom.width);
  const overlap = end - start;
  if (gap < 0 || gap > 145 || overlap < 86) return;
  const width = Math.min(104, overlap - 20);
  return { x: (start + end - width) / 2, y: edge - 5, width, height: gap + 10 };
}

function roundedRect({ x, y, width, height }: Rect) {
  const r = Math.min(17, width / 2, height / 2);
  const right = x + width;
  const bottom = y + height;
  return `M${x + r},${y} H${right - r} Q${right},${y} ${right},${y + r} V${bottom - r} Q${right},${bottom} ${right - r},${bottom} H${x + r} Q${x},${bottom} ${x},${bottom - r} V${y + r} Q${x},${y} ${x + r},${y} Z`;
}

function territories(
  groups: SurnameGroup[],
  positions: Record<string, XYPosition>,
) {
  const cards = new Map(
    Object.entries(positions).map(
      ([id, point]) =>
        [id, { ...point, width: CARD_WIDTH, height: CARD_HEIGHT }] as const,
    ),
  );
  const islands = new Map(
    [...cards].map(
      ([id, { x, y, width, height }]) =>
        [
          id,
          {
            x: x - margin,
            y: y - margin,
            width: width + margin * 2,
            height: height + margin * 2,
          },
        ] as const,
    ),
  );
  const bridges: Array<{ key: string; rect: Rect }> = [];
  return groups.flatMap(({ key, color, people }) => {
    const members = people.filter((id) => cards.has(id));
    if (!members.length) return [];
    const shapes = members.map((id) => islands.get(id)!);
    members.forEach((id, index) => {
      for (const other of members.slice(index + 1)) {
        const rect = corridor(cards.get(id)!, cards.get(other)!);
        if (!rect) continue;
        if (
          [...islands].some(
            ([person, island]) =>
              person !== id && person !== other && intersects(rect, island),
          )
        )
          continue;
        if (
          bridges.some(
            (bridge) => bridge.key !== key && intersects(rect, bridge.rect),
          )
        )
          continue;
        bridges.push({ key, rect });
        shapes.push(rect);
      }
    });
    const x = Math.min(...shapes.map((shape) => shape.x)) - 4;
    const y = Math.min(...shapes.map((shape) => shape.y)) - 4;
    const width =
      Math.max(...shapes.map((shape) => shape.x + shape.width)) - x + 4;
    const height =
      Math.max(...shapes.map((shape) => shape.y + shape.height)) - y + 4;
    return [
      {
        key,
        color,
        path: shapes.map(roundedRect).join(" "),
        bounds: { x, y, width, height },
      },
    ];
  });
}

export function SurnameRegions({
  groups,
  positions,
  highlightedSurname,
}: {
  groups: SurnameGroup[];
  positions: Record<string, XYPosition>;
  highlightedSurname?: string;
}) {
  const id = useId();
  const [x, y, zoom] = useStore((state) => state.transform);
  const regions = useMemo(
    () => territories(groups, positions),
    [groups, positions],
  );
  return (
    <svg className="surname-regions" aria-hidden="true">
      <g
        className="surname-region-world"
        transform={`translate(${x} ${y}) scale(${zoom})`}
      >
        {regions.map(({ key, color, path, bounds }, index) => {
          const outline = `${id}-${index}`;
          const highlighted = key === highlightedSurname;
          return (
            <g
              key={key}
              data-surname={key}
              data-surname-emphasis={
                highlightedSurname && (highlighted ? "highlighted" : "dimmed")
              }
            >
              {/* Mask interior seams where a corridor overlaps the rounded card islands. */}
              <mask id={outline} maskUnits="userSpaceOnUse" {...bounds}>
                <rect {...bounds} fill="white" />
                <path d={path} fill="black" />
              </mask>
              <path
                d={path}
                fill={color}
                fillOpacity={highlighted ? 0.24 : 0.15}
              />
              <path
                d={path}
                fill="none"
                stroke={color}
                strokeOpacity={highlighted ? 1 : 0.78}
                strokeWidth={highlighted ? 4 : 3}
                mask={`url(#${outline})`}
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}
