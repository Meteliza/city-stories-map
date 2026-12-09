import { describe, expect, it } from "vitest";
import { cities } from "../src/shared/cities";
import {
  extractLocation,
  placeEntityCandidates,
  type CommuneGazetteerEntry,
  type RssItem,
} from "../worker/news";
import { languageRules } from "../worker/languages";

const friedrichshain: CommuneGazetteerEntry = {
  nom: "Friedrichshain",
  code: "Q123",
  centre: { type: "Point", coordinates: [13.45, 52.515] },
  population: 10000,
};
const berlinGazetteers = {
  city: cities.berlin,
  communes: [friedrichshain],
  landmarks: [],
};

function normalizeGerman(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("de");
}

function item(title: string): RssItem {
  return {
    title,
    link: "https://example.test/story",
    pubDate: "2025-01-01T12:00:00.000Z",
    description: "",
  };
}

describe("German language rules", () => {
  const rules = languageRules("de");

  it.each("der die das den dem des ein eine einen einem einer eines".split(" "))(
    "requires case-sensitive matching for German landmark titles beginning with %s",
    (article) => {
      expect(rules.landmarkCaseSensitive(`${article} Bevölkerung`)).toBe(true);
    },
  );

  it("uses case-insensitive landmark matching for French and unsupported languages", () => {
    expect(languageRules("fr").landmarkCaseSensitive("La Source")).toBe(false);
    expect(languageRules("es").landmarkCaseSensitive("Der Bevölkerung")).toBe(false);
    expect(rules.landmarkCaseSensitive("Brandenburger Tor")).toBe(false);
  });

  it.each([
    ["Unfall an der Karl-Marx-Allee in Friedrichshain", "Karl-Marx-Allee"],
    ["Demo am Potsdamer Platz", "Potsdamer Platz"],
    ["Sperrung der Friedrichstraße", "Friedrichstraße"],
    ["Neues aus Berlin", undefined],
  ])("finds the earliest street candidate in %s", (text, expected) => {
    expect(rules.streetCandidate(text)).toBe(expected);
  });

  it("classifies German place entities using suffixes and function words", () => {
    expect(rules.isPlaceEntity(normalizeGerman("Olympiastadion"))).toBe(true);
    expect(rules.isPlaceEntity(normalizeGerman("Wannsee"))).toBe(true);
    expect(rules.isPlaceEntity(normalizeGerman("Bahnhof Zoo"))).toBe(true);
    expect(rules.isPlaceEntity(normalizeGerman("Bahnhof"))).toBe(false);
    expect(rules.isPlaceEntity(normalizeGerman("Berlin"))).toBe(false);
    expect(
      placeEntityCandidates(["Bahnhof Zoo", "Berlin"], [], [], rules).map(({ name }) => name),
    ).toEqual(["Bahnhof Zoo"]);
  });

  it("classifies a gazetteer commune before German place terms", () => {
    expect(
      placeEntityCandidates(["Wannsee"], ["Wannsee"], [], languageRules("de")),
    ).toEqual([{ kind: "commune", name: "Wannsee" }]);
  });

  it("uses the German street geocoder result as street precision", async () => {
    const result = await extractLocation(
      item("Unfall an der Karl-Marx-Allee in Friedrichshain"),
      berlinGazetteers,
      async () => ({
        lat: 52.52,
        lon: 13.42,
        score: 1,
        postcode: "",
        name: "Karl-Marx-Allee",
      }),
    );

    expect(result).toMatchObject({
      name: "Karl-Marx-Allee",
      lat: 52.52,
      lon: 13.42,
      precision: "street",
    });
  });

  it("falls back to a Wikidata commune when the street geocoder misses", async () => {
    const result = await extractLocation(item("Meldung in Friedrichshain"), berlinGazetteers);

    expect(result).toMatchObject({
      name: "Friedrichshain",
      lat: 52.515,
      lon: 13.45,
      precision: "commune",
    });
  });

  it("rejects place entities and streets for unsupported languages", () => {
    const rulesForUnknownLanguage = languageRules("es");
    expect(rulesForUnknownLanguage.isPlaceEntity("parque")).toBe(false);
    expect(rulesForUnknownLanguage.streetCandidate("Calle Mayor")).toBeUndefined();
  });
});
