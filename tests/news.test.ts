import { describe, expect, it, vi } from "vitest";
import { cities } from "../src/shared/cities";
import {
  articleExcerpt,
  extractLocation,
  hasWholeWord,
  isAllowedFeedLink,
  parseNominatimResult,
  parseRss,
  placeEntityCandidates,
  truncateSummary,
  type CommuneGazetteerEntry,
  type LocationGazetteers,
  type RssItem,
} from "../worker/news";

const orleansCommune: CommuneGazetteerEntry = {
  nom: "Orléans",
  code: "45234",
  centre: { type: "Point", coordinates: [1.93, 47.84] },
};
const olivetCommune: CommuneGazetteerEntry = {
  nom: "Olivet",
  code: "45232",
  centre: { type: "Point", coordinates: [1.87, 47.86] },
};
const amillyCommune: CommuneGazetteerEntry = {
  nom: "Amilly",
  code: "45004",
  centre: { type: "Point", coordinates: [2.7813, 47.9911] },
};
const saintJeanDeBrayeCommune: CommuneGazetteerEntry = {
  nom: "Saint-Jean-de-Braye",
  code: "45284",
  centre: { type: "Point", coordinates: [1.9695, 47.9216] },
};
const bloisCommune: CommuneGazetteerEntry = {
  nom: "Blois",
  code: "41018",
  centre: {
    type: "Point",
    coordinates: [cities.blois.center.lon, cities.blois.center.lat],
  },
};
const lanceCommune: CommuneGazetteerEntry = {
  nom: "Lancé",
  code: "41113",
  centre: { type: "Point", coordinates: [1.0678, 47.6863] },
};

function gazetteers(
  communes: CommuneGazetteerEntry[] = [orleansCommune, olivetCommune],
  landmarks: LocationGazetteers["landmarks"] = [],
): LocationGazetteers {
  return { city: cities.orleans, communes, landmarks };
}

function bloisGazetteers(
  communes: CommuneGazetteerEntry[] = [bloisCommune, lanceCommune],
): LocationGazetteers {
  return { city: cities.blois, communes, landmarks: [] };
}

function berlinGazetteers(landmarks: LocationGazetteers["landmarks"]): LocationGazetteers {
  return { city: cities.berlin, communes: [], landmarks };
}

function item(title: string, link = "https://example.test/article"): RssItem {
  return { title, link, pubDate: "2025-01-01T12:00:00.000Z", description: "" };
}

describe("whole-word matching", () => {
  it("matches at the start, at the end, and across the whole string", () => {
    expect(hasWholeWord("Mitte und weiter", "Mitte", true)).toBe(true);
    expect(hasWholeWord("vor der Mitte", "Mitte", true)).toBe(true);
    expect(hasWholeWord("Mitte", "Mitte", true)).toBe(true);
  });

  it("rejects matches adjacent to letters or digits", () => {
    expect(hasWholeWord("Mittelpunkt", "Mitte", true)).toBe(false);
    expect(hasWholeWord("Bezirksmitte", "Mitte", true)).toBe(false);
    expect(hasWholeWord("A100", "A10", true)).toBe(false);
    expect(hasWholeWord("XOrléansé", "Orléans", true)).toBe(false);
  });

  it("continues after an embedded occurrence to find a standalone one", () => {
    expect(hasWholeWord("Mittelweg und Mitte", "Mitte", true)).toBe(true);
  });

  it("uses Unicode code points when checking astral neighbors", () => {
    expect(hasWholeWord("🙂Mitte🙂", "Mitte", true)).toBe(true);
    expect(hasWholeWord("𠀀Mitte", "Mitte", true)).toBe(false);
    expect(hasWholeWord("Mitte𠀀", "Mitte", true)).toBe(false);
  });

  it("normalizes apostrophes and case-insensitive accents", () => {
    expect(hasWholeWord("Visite d’Orléans", "d'Orléans", true)).toBe(true);
    expect(
      hasWholeWord(
        "MUSEE des beaux-arts d’ORLEANS",
        "Musée des Beaux-Arts d'Orléans",
        false,
      ),
    ).toBe(true);
  });

  it("does not match an empty target", () => {
    expect(hasWholeWord("", "", true)).toBe(false);
    expect(hasWholeWord(" ", "", false)).toBe(false);
  });
});

describe("RSS parsing", () => {
  it("decodes CDATA and entities, strips description HTML, and normalizes pubDate", () => {
    const result = parseRss(`<rss><channel><item>
      <title><![CDATA[Le centre &amp; la ville]]></title>
      <link>https://example.test/article?a=1&amp;b=2</link>
      <pubDate>Tue, 05 Nov 2024 06:00:00 GMT</pubDate>
      <description><![CDATA[<p>Une &eacute;cole&nbsp;ouvre &#x1F3EB;.</p>]]></description>
    </item></channel></rss>`);

    expect(result).toEqual([
      {
        title: "Le centre & la ville",
        link: "https://example.test/article?a=1&b=2",
        pubDate: "2024-11-05T06:00:00.000Z",
        description: "Une école ouvre 🏫.",
      },
    ]);
  });

  it("decodes entity-escaped description HTML and non-breaking spaces", () => {
    const result = parseRss(`<rss><channel><item>
      <title>Local news</title>
      <link>https://example.test/article</link>
      <pubDate>Tue, 05 Nov 2024 06:00:00 GMT</pubDate>
      <description>&lt;p&gt;à&amp;nbsp;Blois &amp;amp; Vienne&lt;/p&gt;</description>
    </item></channel></rss>`);

    expect(result[0]?.description).toBe("à Blois & Vienne");
  });

  it("limits RSS excerpts to 280 characters with an ellipsis", () => {
    const result = truncateSummary("x".repeat(281));
    expect(result).toHaveLength(280);
    expect(result.endsWith("…")).toBe(true);
  });

  it("accepts HTTP(S) links on an allowed host or its subdomains", () => {
    expect(isAllowedFeedLink("https://franceinfo.fr/article", ["franceinfo.fr"])).toBe(true);
    expect(
      isAllowedFeedLink("https://france3-regions.franceinfo.fr/article", ["franceinfo.fr"]),
    ).toBe(true);
    expect(isAllowedFeedLink("http://www.ici.fr/article", ["ici.fr"])).toBe(true);
  });

  it("rejects unsupported protocols, malformed URLs, and lookalike hosts", () => {
    expect(isAllowedFeedLink("ftp://franceinfo.fr/article", ["franceinfo.fr"])).toBe(false);
    expect(isAllowedFeedLink("/article", ["franceinfo.fr"])).toBe(false);
    expect(
      isAllowedFeedLink("https://franceinfo.fr.attacker.test/article", ["franceinfo.fr"]),
    ).toBe(false);
  });
});

describe("article place extraction helpers", () => {
  it("extracts long paragraphs from the first article and excludes navigation text", () => {
    const navigation = "Bouteilles in the site navigation should never be selected. ".repeat(3);
    const paragraph =
      "Le Stade de La Source accueille les visiteurs &amp; propose des activités culturelles et sportives chaque semaine. ".repeat(
        2,
      );
    const excerpt = articleExcerpt(
      `<nav><p>${navigation}</p></nav><article><p><strong>${paragraph}</strong></p><p>Too short.</p></article>`,
    );

    expect(excerpt).toBe(paragraph.replaceAll("&amp;", "&").trim());
    expect(articleExcerpt(`<p>${paragraph}</p>`)).toBe(paragraph.replaceAll("&amp;", "&").trim());
  });

  it("keeps only typed places and non-main-city communes from NLP entities", () => {
    expect(
      placeEntityCandidates(
        [
          "Bouteilles",
          "Canon",
          "Sciences\n\t\tSanté",
          "Théâtre",
          "Île-de-France",
          "France",
          "Forêt d'Orléans",
          "Stade de La Source",
          "stade de la source",
          "Saint-Jean-de-Braye",
        ],
        ["Saint-Jean-de-Braye"],
        cities.orleans.landmarkStopwords,
      ),
    ).toEqual([
      { kind: "place", name: "Stade de La Source" },
      { kind: "commune", name: "Saint-Jean-de-Braye" },
    ]);
  });
});

describe("news location extraction", () => {
  it("does not match a person named Lance to the commune Lancé", async () => {
    const story = {
      ...item("Vos commerces et initiatives de novembre 2026"),
      description: "Cette initiative, gérée par Maureen Lance, se déroule à Blois.",
    };

    const result = await extractLocation(story, bloisGazetteers());

    expect(result).toMatchObject({ name: "Blois", precision: "commune" });
  });

  it("matches the accented commune name Lancé", async () => {
    const result = await extractLocation(item("Une annonce à Lancé"), bloisGazetteers());

    expect(result).toMatchObject({
      name: "Lancé",
      lat: 47.6863,
      lon: 1.0678,
      precision: "commune",
    });
  });

  it("matches hyphenated commune names and apostrophe variants", async () => {
    const names = [
      { configured: "Saint-Jean-de-Braye", mentioned: "Saint-Jean-de-Braye" },
      { configured: "Saint-Jean-de-la-Ruelle", mentioned: "Saint-Jean-de-la-Ruelle" },
      { configured: "L'Île-Bouchard", mentioned: "L’Île-Bouchard" },
    ];

    for (const [index, name] of names.entries()) {
      const commune: CommuneGazetteerEntry = {
        nom: name.configured,
        code: `4190${index}`,
        centre: {
          type: "Point",
          coordinates: [cities.blois.center.lon, cities.blois.center.lat],
        },
      };
      const result = await extractLocation(
        item(`Une annonce à ${name.mentioned}`),
        bloisGazetteers([bloisCommune, commune]),
      );

      expect(result?.name).toBe(name.configured);
    }
  });

  it("geocodes quartier Saint-Marceau street candidates", async () => {
    const candidates: string[] = [];
    const result = await extractLocation(
      item("Travaux au quartier Saint-Marceau"),
      gazetteers(),
      async (candidate) => {
        candidates.push(candidate);
        return {
          lat: 47.89,
          lon: 1.91,
          score: 0.8,
          postcode: "45100",
          name: "Quartier Saint-Marceau",
        };
      },
    );

    expect(candidates).toEqual(["quartier Saint-Marceau"]);
    expect(result).toMatchObject({ name: "Quartier Saint-Marceau", precision: "street" });
  });

  it("falls through to the Saint-Marceau alias when the BAN street name is absent", async () => {
    const result = await extractLocation(
      item("Travaux au quartier Saint-Marceau"),
      gazetteers(),
      async () => ({
        lat: 47.89,
        lon: 1.91,
        score: 0.8,
        postcode: "45100",
        name: "Rue Saint-Marceau",
      }),
    );

    expect(result).toMatchObject({
      name: "Saint-Marceau",
      lat: 47.892,
      lon: 1.9048,
      precision: "landmark",
    });
  });

  it("matches apostrophe street candidates such as rue d’Illiers", async () => {
    const candidates: string[] = [];
    const result = await extractLocation(
      item("Fermeture temporaire de la rue d’Illiers"),
      gazetteers(),
      async (candidate) => {
        candidates.push(candidate);
        return {
          lat: 47.9,
          lon: 1.91,
          score: 0.9,
          postcode: "45000",
          name: "Rue d’Illiers",
        };
      },
    );

    expect(candidates).toEqual(["rue d’Illiers"]);
    expect(result?.precision).toBe("street");
  });

  it("matches straight-apostrophe BAN names against curly-apostrophe text", async () => {
    const result = await extractLocation(
      item("Accident rue d’Illiers à Orléans"),
      gazetteers(),
      async () => ({
        lat: 47.9,
        lon: 1.91,
        score: 0.9,
        postcode: "45000",
        name: "Rue d'Illiers",
      }),
    );

    expect(result?.precision).toBe("street");
  });

  it("uses a geocoded NLP place entity when it falls within the news radius", async () => {
    const geocodedNames: string[] = [];
    const result = await extractLocation(
      item("Informations locales"),
      gazetteers(),
      undefined,
      {
        entities: ["Stade de La Source"],
        geocodePlace: async (name) => {
          geocodedNames.push(name);
          return { lat: 47.85, lon: 1.91, category: "leisure" };
        },
      },
    );

    expect(geocodedNames).toEqual(["Stade de La Source"]);
    expect(result).toMatchObject({
      name: "Stade de La Source",
      lat: 47.85,
      lon: 1.91,
      precision: "landmark",
    });
  });

  it("uses the main city as the geocoding scope even when absent from the gazetteer", async () => {
    let scope: string | undefined;
    const result = await extractLocation(
      item("Un événement annoncé à Orléans"),
      gazetteers([olivetCommune]),
      undefined,
      {
        entities: ["Stade de La Source"],
        geocodePlace: async (_name, commune) => {
          scope = commune;
          return { lat: 47.9, lon: 1.91, category: "leisure" };
        },
      },
    );

    expect(scope).toBe("Orléans");
    expect(result?.precision).toBe("landmark");
  });

  it("uses an entity commune as the geocoding scope when article text names none", async () => {
    const scopes: (string | undefined)[] = [];
    const result = await extractLocation(
      item("Informations culturelles"),
      gazetteers([
        orleansCommune,
        olivetCommune,
        {
          nom: "Saint-Jean-de-Braye",
          code: "45284",
          centre: { type: "Point", coordinates: [1.9695, 47.9216] },
        },
      ]),
      undefined,
      {
        entities: ["Saint-Jean-de-Braye", "Théâtre Clin d'Oeil"],
        geocodePlace: async (_name, commune) => {
          scopes.push(commune);
          return { lat: 47.909, lon: 1.964, category: "amenity" };
        },
      },
    );

    expect(scopes).toEqual(["Saint-Jean-de-Braye"]);
    expect(result?.precision).toBe("landmark");
  });

  it("rejects an out-of-radius NLP place and falls back to a mentioned commune", async () => {
    const result = await extractLocation(
      item("Une annonce locale à Olivet"),
      gazetteers(),
      undefined,
      {
        entities: ["Stade de La Source"],
        geocodePlace: async () => ({ lat: 48.8566, lon: 2.3522, category: "leisure" }),
      },
    );

    expect(result).toMatchObject({ name: "Olivet", precision: "commune" });
  });

  it("rejects a distant-only commune before entity geocoding", async () => {
    const geocodePlace = vi.fn(async () => ({
      lat: 47.9,
      lon: 1.91,
      category: "highway",
    }));
    const result = await extractLocation(
      item("Informations locales", "https://ici.fr/amilly-un-evenement"),
      gazetteers([orleansCommune, olivetCommune, amillyCommune]),
      undefined,
      { entities: ["avenue de Trévise"], geocodePlace },
    );

    expect(result).toBeUndefined();
    expect(geocodePlace).not.toHaveBeenCalled();
  });

  it("scopes a distant entity commune to prevent a local street namesake", async () => {
    const scopes: (string | undefined)[] = [];
    const result = await extractLocation(
      item("Informations culturelles"),
      gazetteers([orleansCommune, olivetCommune, amillyCommune]),
      undefined,
      {
        entities: ["Amilly", "avenue de Trévise"],
        geocodePlace: async (_name, commune) => {
          scopes.push(commune);
          return undefined;
        },
      },
    );

    expect(scopes).toEqual(["Amilly"]);
    expect(result).toBeUndefined();
    expect(result?.name).not.toBe("avenue de Trévise");
  });

  it("rejects a distant-only story before matching a news alias", async () => {
    const result = await extractLocation(
      item("Amilly : un événement au Zénith", "https://ici.fr/amilly-un-evenement"),
      gazetteers([orleansCommune, olivetCommune, amillyCommune]),
      undefined,
      { entities: [] },
    );

    expect(result).toBeUndefined();
  });

  it("uses a local entity commune for geocoding when article text names none", async () => {
    const scopes: (string | undefined)[] = [];
    const result = await extractLocation(
      item("Informations culturelles"),
      gazetteers([orleansCommune, olivetCommune, amillyCommune, saintJeanDeBrayeCommune]),
      undefined,
      {
        entities: ["Amilly", "Saint-Jean-de-Braye", "Théâtre Clin d'Oeil"],
        geocodePlace: async (_name, commune) => {
          scopes.push(commune);
          return undefined;
        },
      },
    );

    expect(scopes).toEqual(["Saint-Jean-de-Braye"]);
    expect(result).toMatchObject({
      name: "Saint-Jean-de-Braye",
      lat: 47.9216,
      lon: 1.9695,
      precision: "commune",
    });
  });

  it("uses a mentioned local commune when a distant commune is also named", async () => {
    const scopes: (string | undefined)[] = [];
    const result = await extractLocation(
      {
        ...item("Amilly : un événement à Saint-Jean-de-Braye", "https://ici.fr/amilly/article"),
        description: "Le sujet concerne Amilly et Saint-Jean-de-Braye.",
      },
      gazetteers([orleansCommune, olivetCommune, amillyCommune, saintJeanDeBrayeCommune]),
      undefined,
      {
        entities: ["avenue de Trévise"],
        geocodePlace: async (_name, commune) => {
          scopes.push(commune);
          return parseNominatimResult(
            {
              lat: 47.9029,
              lon: 1.9093,
              category: "highway",
              boundingbox: ["47.902", "47.904", "1.908", "1.911"],
              address: { city: "Orléans" },
            },
            commune,
          );
        },
      },
    );

    expect(scopes).toEqual(["Saint-Jean-de-Braye"]);
    expect(result).toMatchObject({ name: "Saint-Jean-de-Braye", precision: "commune" });
  });

  it("rejects Nominatim results with bounding boxes larger than five kilometers", () => {
    expect(
      parseNominatimResult({
        lat: "47.9",
        lon: "1.9",
        category: "leisure",
        boundingbox: ["47.8", "48.0", "1.8", "2.0"],
      }),
    ).toBeUndefined();
  });

  it("matches expected communes in Nominatim district address fields", () => {
    expect(
      parseNominatimResult(
        {
          lat: "52.5",
          lon: "13.4",
          category: "highway",
          address: { city: "Berlin", suburb: "Kreuzberg" },
        },
        "Kreuzberg",
      ),
    ).toMatchObject({ lat: 52.5, lon: 13.4, category: "highway" });

    expect(
      parseNominatimResult(
        {
          lat: "52.5",
          lon: "13.4",
          category: "highway",
          address: { city: "Berlin", suburb: "Neukölln" },
        },
        "Kreuzberg",
      ),
    ).toBeUndefined();
  });

  it("keeps the optional Nominatim result name", () => {
    expect(
      parseNominatimResult({
        lat: "52.52",
        lon: "13.42",
        category: "highway",
        name: "Karl-Marx-Allee",
      }),
    ).toEqual({
      lat: 52.52,
      lon: 13.42,
      category: "highway",
      name: "Karl-Marx-Allee",
    });
  });

  it("rejects a BAN result outside department 45 and falls through", async () => {
    const result = await extractLocation(
      item("La rue Édouard Vaillant à Tours"),
      gazetteers(),
      async () => ({
        lat: 47.9029,
        lon: 1.9093,
        score: 0.9,
        postcode: "37000",
      }),
    );

    expect(result).toBeUndefined();
  });

  it("selects the longest whole-word landmark match", async () => {
    const result = await extractLocation(
      item("Réfection de la statue équestre de Jeanne d'Arc"),
      gazetteers(undefined, [
        { title: "Jeanne d'Arc", lat: 47.9, lon: 1.9 },
        { title: "statue équestre de Jeanne d'Arc", lat: 47.91, lon: 1.92 },
      ]),
    );

    expect(result).toMatchObject({
      name: "statue équestre de Jeanne d'Arc",
      lat: 47.91,
      precision: "landmark",
    });
  });

  it("does not match an article-led German landmark against a lowercase phrase", async () => {
    const result = await extractLocation(
      item("Polizei bittet um Hinweise aus der Bevölkerung"),
      berlinGazetteers([{ title: "Der Bevölkerung", lat: 52.5189, lon: 13.3761 }]),
    );

    expect(result).toBeUndefined();
  });

  it("matches an article-led German landmark with matching article case", async () => {
    const result = await extractLocation(
      item("Der Bevölkerung"),
      berlinGazetteers([{ title: "Der Bevölkerung", lat: 52.5189, lon: 13.3761 }]),
    );

    expect(result).toMatchObject({
      name: "Der Bevölkerung",
      lat: 52.5189,
      lon: 13.3761,
      precision: "landmark",
    });
  });

  it("keeps case-insensitive French landmark matching for lowercase articles", async () => {
    const city = { ...cities.orleans, newsLandmarks: [] };
    const result = await extractLocation(
      item("Une activité dans le quartier de la Source"),
      { city, communes: [], landmarks: [{ title: "La Source", lat: 47.9, lon: 1.9 }] },
    );

    expect(result).toMatchObject({
      name: "La Source",
      lat: 47.9,
      lon: 1.9,
      precision: "landmark",
    });
  });

  it("matches French landmark apostrophes, accents, and case insensitively", async () => {
    const city = { ...cities.orleans, newsLandmarks: [] };
    const result = await extractLocation(
      item("MUSEE des beaux-arts d’ORLEANS"),
      {
        city,
        communes: [],
        landmarks: [{ title: "Musée des Beaux-Arts d'Orléans", lat: 47.9, lon: 1.9 }],
      },
    );

    expect(result).toMatchObject({
      name: "Musée des Beaux-Arts d'Orléans",
      lat: 47.9,
      lon: 1.9,
      precision: "landmark",
    });
  });

  it("reuses a gazetteer matcher without retaining a previous text match", async () => {
    const sharedGazetteers = {
      city: { ...cities.orleans, newsLandmarks: [] },
      communes: [],
      landmarks: [
        { title: "Gare d'Orléans", lat: 47.9, lon: 1.9 },
        { title: "Cathédrale Sainte-Croix", lat: 47.91, lon: 1.91 },
      ],
    };
    const first = await extractLocation(
      item("Visite de la Gare d'Orléans"),
      sharedGazetteers,
    );
    const second = await extractLocation(
      item("Visite de la Cathédrale Sainte-Croix"),
      sharedGazetteers,
    );

    expect(first).toMatchObject({ name: "Gare d'Orléans", precision: "landmark" });
    expect(second).toMatchObject({ name: "Cathédrale Sainte-Croix", precision: "landmark" });
  });

  it("builds a fresh matcher for a different gazetteer object", async () => {
    const city = { ...cities.orleans, newsLandmarks: [] };
    const firstGazetteers = {
      city,
      communes: [],
      landmarks: [{ title: "Gare d'Orléans", lat: 47.9, lon: 1.9 }],
    };
    const first = await extractLocation(
      item("Visite de la Gare d'Orléans"),
      firstGazetteers,
    );
    const freshGazetteers = {
      city,
      communes: [],
      landmarks: [{ title: "Musée des Beaux-Arts d'Orléans", lat: 47.92, lon: 1.92 }],
    };
    const result = await extractLocation(
      item("Visite du Musée des Beaux-Arts d'Orléans"),
      freshGazetteers,
    );

    expect(first).toMatchObject({
      name: "Gare d'Orléans",
      precision: "landmark",
    });
    expect(result).toMatchObject({
      name: "Musée des Beaux-Arts d'Orléans",
      lat: 47.92,
      lon: 1.92,
      precision: "landmark",
    });
  });

  it("uses the city center instead of the main-city commune centroid", async () => {
    const result = await extractLocation(item("Accident à Orléans"), gazetteers());

    expect(result).toMatchObject({
      name: "Orléans",
      lat: cities.orleans.center.lat,
      lon: cities.orleans.center.lon,
      precision: "commune",
    });
  });

  it("prefers an in-radius URL slug commune over a mentioned city", async () => {
    const result = await extractLocation(
      item(
        "Orléans Métropole : nouveau parking",
        "https://www.francebleu.fr/infos/olivet-nouveau-parking-123",
      ),
      gazetteers(),
      undefined,
      { entities: [] },
    );

    expect(result).toMatchObject({
      name: "Olivet",
      lat: 47.86,
      lon: 1.87,
      precision: "commune",
    });
  });

  it("keeps a mentioned city when there is no suburban URL slug", async () => {
    const result = await extractLocation(
      item("Orléans Métropole : nouveau parking"),
      gazetteers(),
      undefined,
      { entities: [] },
    );

    expect(result).toMatchObject({
      name: "Orléans",
      lat: cities.orleans.center.lat,
      lon: cities.orleans.center.lon,
      precision: "commune",
    });
  });

  it("matches a curated alias before place-feature landmarks", async () => {
    const result = await extractLocation(
      item("Orléans Loiret Basket à CO'Met"),
      gazetteers(undefined, [{ title: "Loiret", lat: 47.9, lon: 1.9 }]),
    );

    expect(result).toMatchObject({
      name: "CO'Met",
      lat: 47.871842,
      lon: 1.913896,
      precision: "landmark",
    });
  });

  it("ignores stopword-only place-feature landmarks and falls through to commune", async () => {
    const result = await extractLocation(
      item("Une information locale dans le Loiret à Orléans"),
      gazetteers(undefined, [{ title: "Loiret", lat: 47.9, lon: 1.9 }]),
    );

    expect(result).toMatchObject({
      name: "Orléans",
      precision: "commune",
    });
  });

  it("prefers a non-city commune when several commune names match", async () => {
    const result = await extractLocation(
      item("Le gymnase d'Olivet accueille les visiteurs d'Orléans"),
      gazetteers(),
    );

    expect(result).toMatchObject({ name: "Olivet", precision: "commune" });
  });

  it("matches a commune from a URL slug", async () => {
    const dampierre: CommuneGazetteerEntry = {
      nom: "Dampierre-en-Burly",
      code: "45123",
      centre: { type: "Point", coordinates: [1.9093, 47.9029] },
    };
    const result = await extractLocation(
      item("Actualité locale", "https://example.test/loiret-45/dampierre-en-burly/article"),
      gazetteers([dampierre]),
    );

    expect(result).toMatchObject({ name: "Dampierre-en-Burly", precision: "commune" });
  });

  it("drops items with no match", async () => {
    const result = await extractLocation(item("Une annonce sans lieu"), gazetteers());
    expect(result).toBeUndefined();
  });
});
