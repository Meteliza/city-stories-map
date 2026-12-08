import { describe, expect, it } from "vitest";
import { rowsToFeatureCollection, type WikidataRow } from "../worker/features";

function row(values: Record<string, string>): WikidataRow {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { type: "literal", value }]),
  );
}

describe("rowsToFeatureCollection", () => {
  it("deduplicates repeated rows, prefers first values, and converts coordinates and media", () => {
    const result = rowsToFeatureCollection([
      row({
        item: "http://www.wikidata.org/entity/Q1",
        itemLabel: "First label",
        itemDescription: "",
        coord: "Point(1.9 47.9)",
        types: "Q178561",
        pointInTime: "",
        startTime: "1428-10-30T00:00:00Z",
        image: "https://commons.wikimedia.org/wiki/Special:FilePath/Story.jpg",
        article: "https://fr.wikipedia.org/wiki/Si%C3%A8ge_d%27Orl%C3%A9ans",
      }),
      row({
        item: "http://www.wikidata.org/entity/Q1",
        itemLabel: "Later label",
        itemDescription: "A later description",
        coord: "Point(1.8 47.8)",
        types: "Q1656682",
        image: "https://commons.wikimedia.org/wiki/Special:FilePath/Later.jpg",
      }),
    ]);

    expect(result.features).toHaveLength(1);
    expect(result.features[0]).toMatchObject({
      id: "Q1",
      geometry: { coordinates: [1.9, 47.9] },
      properties: {
        id: "Q1",
        title: "First label",
        description: "A later description",
        category: "event",
        year: 1428,
        image: "https://commons.wikimedia.org/wiki/Special:FilePath/Story.jpg?width=320",
        wikipediaTitle: "Siège d'Orléans",
      },
    });
  });

  it("drops administrative items", () => {
    const result = rowsToFeatureCollection([
      row({
        item: "http://www.wikidata.org/entity/QADMIN",
        itemLabel: "Orléans",
        coord: "Point(1.9 47.9)",
        types: "Q484170,Q123",
      }),
    ]);
    expect(result.features).toEqual([]);
  });

  it("categorizes sieges as events and heritage as heritage", () => {
    const result = rowsToFeatureCollection([
      row({
        item: "http://www.wikidata.org/entity/Qsiege",
        itemLabel: "A siege",
        coord: "Point(1.9 47.9)",
        types: "Q188055",
      }),
      row({
        item: "http://www.wikidata.org/entity/Qheritage",
        itemLabel: "A monument",
        coord: "Point(1.9 47.9)",
        types: "Q123",
        heritage: "true",
        inception: "-0050-01-01T00:00:00Z",
      }),
    ]);

    expect(result.features.map((feature) => feature.properties.category)).toEqual(["event", "heritage"]);
    expect(result.features[1].properties.year).toBe(-50);
  });

  it("defaults article-only items to place and omits absent optional properties", () => {
    const result = rowsToFeatureCollection([
      row({
        item: "Qplace",
        itemLabel: "A place",
        coord: "Point(1.9 47.9)",
        article: "https://fr.wikipedia.org/wiki/Un_lieu",
      }),
    ]);

    expect(result.features[0].properties).toEqual({
      id: "Qplace",
      title: "A place",
      category: "place",
      wikipediaTitle: "Un lieu",
      wikipediaUrl: "https://fr.wikipedia.org/wiki/Un_lieu",
      wikidataUrl: "https://www.wikidata.org/wiki/Qplace",
    });
  });

  it("skips rows without a valid point", () => {
    const result = rowsToFeatureCollection([
      row({ item: "Qbad", itemLabel: "Bad point", coord: "not wkt" }),
    ]);
    expect(result.features).toEqual([]);
  });
});
