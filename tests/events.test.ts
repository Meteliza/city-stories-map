import { describe, expect, it } from "vitest";
import { cities } from "../src/shared/cities";
import {
  curatedEventsToFeatures,
  mergeEventFeatures,
  wikidataEventsToFeatures,
  type CuratedEvent,
} from "../worker/events";
import { eventsQuery } from "../worker/eventsQuery";
import { rowsToFeatureCollection, type WikidataRow } from "../worker/features";

function row(values: Record<string, string>): WikidataRow {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { type: "literal", value }]),
  );
}

const emptyPlaces = { type: "FeatureCollection" as const, features: [] };

function curated(id: string, wikipediaTitle?: string): CuratedEvent {
  return {
    id,
    title: id,
    date: "1429",
    year: 1429,
    description: "A curated event",
    lat: 47.9029,
    lon: 1.9093,
    ...(wikipediaTitle ? { wikipediaTitle } : {}),
  };
}

describe("historical event features", () => {
  it("bounds event subclass paths and excludes recurring event editions", () => {
    expect(eventsQuery).not.toContain("wdt:P279*");
    expect(eventsQuery).toContain("wd:Q27968055");
    expect(eventsQuery).toContain(
      "FILTER NOT EXISTS { VALUES ?excludedType { wd:Q3890208 wd:Q35823051 } ?item wdt:P31 ?excludedType . }",
    );
  });

  it("drops events whose coordinates are outside the city radius", () => {
    const features = wikidataEventsToFeatures(
      [
        row({
          item: "http://www.wikidata.org/entity/Q100",
          itemLabel: "Event in Paris",
          date: "1572-08-24T00:00:00Z",
          coord: "Point(2.3522 48.8566)",
        }),
      ],
      cities.orleans,
    );

    expect(features).toEqual([]);
  });

  it("falls back to a nearby location coordinate and marks it approximate", () => {
    const features = wikidataEventsToFeatures(
      [
        row({
          item: "http://www.wikidata.org/entity/Q101",
          itemLabel: "Event near Orléans",
          date: "1429-05-08T00:00:00Z",
          locCoord: "Point(1.9093 47.9029)",
        }),
      ],
      cities.orleans,
    );

    expect(features[0]).toMatchObject({
      geometry: { coordinates: [1.9093, 47.9029] },
      properties: {
        category: "event",
        date: "1429-05-08",
        year: 1429,
        approximate: true,
        source: "wikidata",
      },
    });
  });

  it("drops an out-of-radius event coord even when locCoord is nearby", () => {
    const features = wikidataEventsToFeatures(
      [
        row({
          item: "http://www.wikidata.org/entity/Q105",
          itemLabel: "Event with a Paris location",
          date: "1534-10-17T00:00:00Z",
          coord: "Point(2.3522 48.8566)",
          locCoord: "Point(1.9093 47.9029)",
        }),
      ],
      cities.orleans,
    );

    expect(features).toEqual([]);
  });

  it("reduces Wikidata dates to the precision represented by their values", () => {
    const features = wikidataEventsToFeatures(
      [
        row({
          item: "http://www.wikidata.org/entity/Q106",
          itemLabel: "Month-precision event",
          date: "1429-05-01T00:00:00Z",
          coord: "Point(1.9093 47.9029)",
        }),
        row({
          item: "http://www.wikidata.org/entity/Q107",
          itemLabel: "Year-precision event",
          date: "1429-01-01T00:00:00Z",
          coord: "Point(1.9093 47.9029)",
        }),
        row({
          item: "http://www.wikidata.org/entity/Q108",
          itemLabel: "Day-precision event",
          date: "1429-05-08T00:00:00Z",
          coord: "Point(1.9093 47.9029)",
        }),
      ],
      cities.orleans,
    );

    expect(features.map((feature) => feature.properties.date)).toEqual([
      "1429-05",
      "1429",
      "1429-05-08",
    ]);
  });

  it("preserves the precision of curated event dates", () => {
    const features = curatedEventsToFeatures([
      { ...curated("curated-date"), date: "1429-01-01" },
    ]);

    expect(features[0].properties.date).toBe("1429-01-01");
  });

  it("builds curated Wikipedia links using the city's language", () => {
    const features = curatedEventsToFeatures(
      [curated("berlin-history", "Berlin wall")],
      "de",
    );

    expect(features[0].properties.wikipediaUrl).toBe(
      "https://de.wikipedia.org/wiki/Berlin_wall",
    );
  });

  it("prefers curated events over Wikidata events with the same article title", () => {
    const curatedFeatures = curatedEventsToFeatures([
      curated("orleans-siege-1428", "Siège d'Orléans (1428-1429)"),
    ]);
    const places = rowsToFeatureCollection([
      row({
        item: "http://www.wikidata.org/entity/Q104",
        itemLabel: "Existing siege event",
        coord: "Point(1.9093 47.9029)",
        types: "Q178561",
        article: "https://fr.wikipedia.org/wiki/Si%C3%A8ge_d%27Orl%C3%A9ans_(1428-1429)",
      }),
    ]);
    const wikidataFeatures = wikidataEventsToFeatures(
      [
        row({
          item: "http://www.wikidata.org/entity/Q102",
          itemLabel: "Siège d'Orléans",
          date: "1428-10-12T00:00:00Z",
          coord: "Point(1.9093 47.9029)",
          wp: "https://fr.wikipedia.org/wiki/Si%C3%A8ge_d%27Orl%C3%A9ans_(1428-1429)",
        }),
      ],
      cities.orleans,
    );

    const result = mergeEventFeatures(places, wikidataFeatures, curatedFeatures);
    expect(result.features).toHaveLength(1);
    expect(result.features[0].properties.source).toBe("curated");
  });

  it("keeps curated events that intentionally share an article title", () => {
    const result = mergeEventFeatures(
      emptyPlaces,
      [],
      curatedEventsToFeatures([
        curated("orleans-cathedrale-1568", "Cathédrale Sainte-Croix d'Orléans"),
        curated("orleans-cathedrale-1601", "Cathédrale Sainte-Croix d'Orléans"),
      ]),
    );

    expect(result.features).toHaveLength(2);
  });

  it("deduplicates Wikidata events already present as place events", () => {
    const places = rowsToFeatureCollection([
      row({
        item: "http://www.wikidata.org/entity/Q103",
        itemLabel: "Existing event",
        coord: "Point(1.9093 47.9029)",
        types: "Q178561",
      }),
    ]);
    const events = wikidataEventsToFeatures(
      [
        row({
          item: "http://www.wikidata.org/entity/Q103",
          itemLabel: "Existing event",
          date: "1500-01-01T00:00:00Z",
          coord: "Point(1.9093 47.9029)",
        }),
      ],
      cities.orleans,
    );

    expect(mergeEventFeatures(places, events, []).features).toHaveLength(1);
  });
});
