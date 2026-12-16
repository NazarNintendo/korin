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
