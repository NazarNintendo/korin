import { expect, it } from "vitest";
import {
  emptyPerson,
  parentDetails,
  partnerDetails,
  type Graph,
} from "./domain";
import { visibleKin } from "./kinship";

it("derives kinship from known parentage and leaves partnership out of the paths", () => {
  const graph: Graph = {
    people: [
      "focus",
      "parent",
      "grandparent",
      "sibling",
      "aunt",
      "cousin",
      "partner",
    ].map((id) => ({ ...emptyPerson, id })),
    relationships: [
      ["parent", "focus"],
      ["parent", "sibling"],
      ["grandparent", "parent"],
      ["grandparent", "aunt"],
      ["aunt", "cousin"],
    ].map(([source, target]) => ({
      id: source + target,
      source,
      target,
      details: parentDetails,
    })),
    more: [],
    limited: false,
  };
  graph.relationships.push({
    id: "union",
    source: "aunt",
    target: "partner",
    details: partnerDetails,
  });
  expect(
    Object.fromEntries(
      visibleKin(graph, "focus").map(({ person, labels }) => [
        person.id,
        labels,
      ]),
    ),
  ).toEqual({
    grandparent: ["Grandparent"],
    sibling: ["Sibling"],
    aunt: ["Parent’s sibling"],
    cousin: ["Cousin"],
  });
});
