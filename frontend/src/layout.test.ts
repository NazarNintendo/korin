import ELK from "elkjs/lib/elk.bundled.js";
import { expect, it } from "vitest";
import {
  emptyPerson,
  parentDetails,
  partnerDetails,
  type Graph,
  type Relationship,
} from "./domain";
import { layoutGraph } from "./layout";
import { bridgeCrossings, type RoutedEdge } from "./line-bridges";
import { routeParentage } from "./parentage-layout";

it("keeps a shared ancestor unique and routes children through their actual parents", async () => {
  const edge = (
    source: string,
    target: string,
    type = "parent",
  ): Relationship => ({
    id: source + target,
    source,
    target,
    details: type === "parent" ? parentDetails : partnerDetails,
  });
  const graph: Graph = {
    people: ["ancestor", "a", "b", "c", "one", "two", "three"].map((id) => ({
      ...emptyPerson,
      id,
    })),
    relationships: [
      edge("ancestor", "a"),
      edge("ancestor", "b"),
      edge("a", "b", "partner"),
      edge("a", "one"),
      edge("b", "one"),
      edge("a", "two"),
      edge("b", "two"),
      edge("a", "three"),
      edge("c", "three"),
    ],
    more: [],
    limited: false,
  };
  const result = await layoutGraph(graph, "a", new ELK());
  expect(Object.keys(result.positions)).toHaveLength(graph.people.length);
  expect(result.positions.ancestor.y).toBeLessThan(result.positions.a.y);
  expect(result.positions.a.y).toBe(result.positions.b.y);
  expect(result.positions.one.y).toBeGreaterThan(result.positions.a.y);
  expect(result.junctions).toHaveLength(2);
  expect(result.edges.find((edge) => edge.target === "one")?.source).toBe(
    "junction/a/b",
  );
  expect(result.edges.find((edge) => edge.target === "three")?.source).toBe(
    "junction/a/c",
  );
});

it("keeps generation order when a partnership spans an ancestry edge", async () => {
  const graph: Graph = {
    people: ["parent", "child"].map((id) => ({ ...emptyPerson, id })),
    relationships: [
      {
        id: "parent-link",
        source: "parent",
        target: "child",
        details: parentDetails,
      },
      {
        id: "union",
        source: "child",
        target: "parent",
        details: partnerDetails,
      },
    ],
    more: [],
    limited: false,
  };
  const result = await layoutGraph(graph, "child", new ELK());
  expect(result.positions.parent.y).toBeLessThan(result.positions.child.y);
  expect(result.edges).toHaveLength(2);
});

it("orders the parents of two partners by the position of their own child", async () => {
  const graph = {
    people: ["a", "b", "c", "d", "leftChild", "rightChild"].map((id) => ({
      id,
    })),
    relationships: [
      ...[
        ["a", "b"],
        ["c", "d"],
        ["leftChild", "rightChild"],
      ].map(([source, target]) => ({
        id: `${source}/${target}`,
        source,
        target,
        details: partnerDetails,
      })),
      ...[
        ["a", "leftChild"],
        ["b", "leftChild"],
        ["c", "rightChild"],
        ["d", "rightChild"],
      ].map(([source, target]) => ({
        id: `${source}/${target}`,
        source,
        target,
        details: parentDetails,
      })),
    ],
  };
  const { positions, edges } = await layoutGraph(graph, "leftChild", new ELK());
  expect(positions.leftChild.x).toBeLessThan(positions.rightChild.x);
  expect(positions.b.x).toBeLessThan(positions.c.x);
  expect(edges.every((edge) => !edge.data?.path.includes(" A "))).toBe(true);
});

it("draws one straight sibling bar per family in separate lanes when they overlap", () => {
  const positions = {
    a: { x: 0, y: 0 },
    b: { x: 325, y: 0 },
    c: { x: 650, y: 0 },
    d: { x: 975, y: 0 },
    first: { x: 0, y: 206 },
    second: { x: 650, y: 206 },
    third: { x: 325, y: 206 },
    fourth: { x: 975, y: 206 },
  };
  const links = (target: string, sources: string[]) =>
    sources.map((source) => ({ id: `${source}/${target}`, source, target }));
  const { edges, junctions } = routeParentage(
    positions,
    new Map([
      ["first", links("first", ["a", "b"])],
      ["second", links("second", ["a", "b"])],
      ["third", links("third", ["c", "d"])],
      ["fourth", links("fourth", ["c", "d"])],
    ]),
    "a",
    276,
    106,
  );
  const to = (id: string) =>
    edges.find((edge) => edge.target === id)?.data?.path;
  expect(junctions).toHaveLength(2);
  expect(to("second")).toMatch(/^M 788,\d+ L 788,206 $/);
  expect(to("fourth")).toMatch(/^M 1113,\d+ L 1113,206 $/);
  const firstLane = String(to("second")).match(/M 788,(\d+)/)?.[1];
  const secondLane = String(to("fourth")).match(/M 1113,(\d+)/)?.[1];
  expect(firstLane).not.toBe(secondLane);
  expect(to("first")).toContain(`M 138,${firstLane} L 788,${firstLane}`);
  expect(to("third")).toContain(`M 463,${secondLane} L 1113,${secondLane}`);
});

it("routes a long parentage edge through a clear column instead of through an intermediate card", () => {
  const positions = {
    parent: { x: 0, y: 0 },
    intermediate: { x: 0, y: 206 },
    child: { x: 0, y: 412 },
  };
  const { edges } = routeParentage(
    positions,
    new Map([["child", [{ id: "long", source: "parent", target: "child" }]]]),
    "parent",
    276,
    106,
  );
  const column = Number(String(edges[0].data?.path).match(/H (-?\d+) V/)?.[1]);
  expect(column < 0 || column > 276).toBe(true);
});

it("keeps the adoptive and biological routes to the same child distinct", async () => {
  const { edges, junctions, positions } = await layoutGraph(
    {
      people: ["a", "b", "child"].map((id) => ({ id })),
      relationships: [
        {
          id: "biological",
          source: "a",
          target: "child",
          details: { type: "parent", kind: "biological" },
        },
        {
          id: "adoptive",
          source: "b",
          target: "child",
          details: { type: "parent", kind: "adoptive" },
        },
        {
          id: "union",
          source: "a",
          target: "b",
          details: { type: "partner", kind: "marriage" },
          ended: true,
        },
      ],
    },
    "a",
    new ELK(),
  );
  expect(junctions).toHaveLength(0);
  const childCenter = positions.child.x + 138;
  expect(edges.find(({ id }) => id === "biological")).toMatchObject({
    source: "a",
    data: {
      adoptive: false,
      path: expect.stringContaining(`L ${childCenter},${positions.child.y}`),
    },
  });
  expect(edges.find(({ id }) => id === "adoptive")).toMatchObject({
    source: "b",
    data: {
      adoptive: true,
      path: expect.stringContaining(
        `L ${childCenter + 12},${positions.child.y}`,
      ),
    },
  });
  expect(edges.find(({ id }) => id === "union")?.data).toMatchObject({
    marriage: true,
    ended: true,
  });
});

it("draws a bridge when a family junction would line up with another family's child", () => {
  const positions = {
    a: { x: 0, y: 0 },
    b: { x: 325, y: 0 },
    c: { x: 659, y: 0 },
    d: { x: 984, y: 0 },
    leftChild: { x: 162.5, y: 206 },
    rightChild: { x: 487.5, y: 206 },
  };
  const links = (target: string, sources: string[]) =>
    sources.map((source) => ({ id: `${source}/${target}`, source, target }));
  const { edges, junctions } = routeParentage(
    positions,
    new Map([
      ["leftChild", links("leftChild", ["c", "d"])],
      ["rightChild", links("rightChild", ["a", "b"])],
    ]),
    "a",
    276,
    106,
  );
  const routed = bridgeCrossings(edges);
  const junction = junctions.find(({ id }) => id === "junction/a/b")!;
  expect(routed.some((edge) => edge.data?.path.includes(" A "))).toBe(true);
  expect(junction.position.x + junction.width! / 2).not.toBe(300.5);
});

it("draws an upward circular bridge and clears the lower line at its crest", () => {
  const route = (
    id: string,
    path: string,
    type: RoutedEdge["type"],
  ): RoutedEdge => ({
    id,
    source: "parent",
    target: "child",
    type,
    data: { path },
  });
  const [over, under, junction] = bridgeCrossings([
    route("over", "M0 40H80", "parentage"),
    route("under", "M30 80V12Q30 10 32 10L48 10", "partnership"),
    route("junction", "M55 0V40", "parentage"),
  ]);
  expect(over.data?.path).toBe("M0 40L 23,40 A 7,7 0 0 1 37,40 L 80,40 ");
  expect(under.data?.path).toBe(
    "M30 80L 30,36 M 30,30 L 30,12 Q30 10 32 10L48 10",
  );
  expect(junction.data?.path).toBe("M55 0V40");

  const [reverse] = bridgeCrossings([
    route("reverse", "M80 40L0 40", "partnership"),
    route("vertical", "M30 0L30 80", "parentage"),
  ]);
  expect(reverse.data?.path).toContain("A 7,7 0 0 0 23,40");
});
