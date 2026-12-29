import { expect, it } from "vitest";
import {
  emptyPerson,
  parentDetails,
  partnerDetails,
  type DateValue,
  type Graph,
} from "./domain";
import { directRelationships, visibleKin } from "./kinship";
import { translation } from "./locale";

const year = (year: number): DateValue => ({
  qualifier: "exact",
  start: { year },
});

it("orders parents, unions and children by date, then name, leaving unknown dates last", () => {
  const graph: Graph = {
    people: [
      { ...emptyPerson, id: "focus" },
      { ...emptyPerson, id: "child", given_name: "Ada" },
      { ...emptyPerson, id: "older", given_name: "Zoe", birth: year(2004) },
      { ...emptyPerson, id: "younger", given_name: "Ann", birth: year(2009) },
      { ...emptyPerson, id: "twin", given_name: "Ben", birth: year(2009) },
      { ...emptyPerson, id: "partner" },
      { ...emptyPerson, id: "parent" },
    ],
    relationships: [
      { id: "child", source: "focus", target: "child", details: parentDetails },
      {
        id: "later",
        source: "partner",
        target: "focus",
        details: { ...partnerDetails, start: year(2002) },
      },
      { id: "twin", source: "focus", target: "twin", details: parentDetails },
      {
        id: "parent",
        source: "parent",
        target: "focus",
        details: parentDetails,
      },
      {
        id: "earlier",
        source: "partner",
        target: "focus",
        details: { ...partnerDetails, start: year(1990) },
      },
      {
        id: "younger",
        source: "focus",
        target: "younger",
        details: parentDetails,
      },
      {
        id: "older",
        source: "focus",
        target: "older",
        details: { ...parentDetails, kind: "adoptive" },
      },
    ],
    more: [],
    limited: false,
  };
  expect(
    directRelationships(graph, "focus").map(({ edge }) => edge.id),
  ).toEqual([
    "parent",
    "earlier",
    "later",
    "older",
    "younger",
    "twin",
    "child",
  ]);
});

it("orders visible kin by role and age and counts a sibling with two shared parents once", () => {
  const graph: Graph = {
    people: [
      "grandchild",
      "child",
      "niece",
      "cousin",
      "younger",
      "older",
      "aunt",
      "grandparent",
      "mother",
      "father",
      "focus",
    ].map((id) => ({
      ...emptyPerson,
      id,
      birth: year(id === "older" ? 1982 : 1985),
    })),
    relationships: [
      ["focus", "child"],
      ["child", "grandchild"],
      ["mother", "focus"],
      ["father", "focus"],
      ["mother", "younger"],
      ["father", "younger"],
      ["mother", "older"],
      ["older", "niece"],
      ["grandparent", "mother"],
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
  for (const t of Object.values(translation)) {
    expect(
      visibleKin(graph, "focus", t).map(({ person }) => person.id),
    ).toEqual([
      "grandparent",
      "aunt",
      "older",
      "younger",
      "cousin",
      "niece",
      "grandchild",
    ]);
  }
});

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
