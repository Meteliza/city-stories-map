import { describe, expect, it } from "vitest";
import {
  cities,
  defaultCity,
  enabledCities,
  resolveDefaultCity,
} from "../src/shared/cities";
import {
  distanceKm,
  type CuratedEvent,
} from "../worker/events";
import {
  extractLocation,
  isAllowedFeedLink,
  placeEntityCandidates,
  type CommuneGazetteerEntry,
  type LocationGazetteers,
} from "../worker/news";
import bloisHistory from "../worker/data/blois-history.json";
import orleansHistory from "../worker/data/orleans-history.json";
import toursHistory from "../worker/data/tours-history.json";

const histories: Record<string, CuratedEvent[]> = {
  orleans: orleansHistory as CuratedEvent[],
  tours: toursHistory as CuratedEvent[],
  blois: bloisHistory as CuratedEvent[],
};

describe("configured cities", () => {
  it("has valid radii, in-radius landmarks, unique feed ids, and feed hosts", () => {
    for (const city of Object.values(cities)) {
      expect(city.radiusKm).toBeGreaterThan(0);
      expect(city.newsRadiusKm).toBeGreaterThan(0);
      expect(new Set(city.newsFeeds.map((feed) => feed.id)).size).toBe(city.newsFeeds.length);
      for (const feed of city.newsFeeds) expect(feed.linkHosts.length).toBeGreaterThan(0);
      for (const landmark of city.newsLandmarks) {
        expect(
          distanceKm(city.center, { lat: landmark.lat, lon: landmark.lon }),
        ).toBeLessThanOrEqual(city.newsRadiusKm);
      }
    }

    const infoTours = cities.tours.newsFeeds.find((feed) => feed.id === "infotours");
    expect(infoTours).toBeDefined();
    expect(isAllowedFeedLink("https://info-tours.fr/article", infoTours?.linkHosts ?? [])).toBe(
      true,
    );
  });

  it("validates every curated history point and globally unique id", () => {
    const ids = new Set<string>();
    for (const [cityId, events] of Object.entries(histories)) {
      const city = cities[cityId];
      expect(city).toBeDefined();
      for (const event of events) {
        expect(event.id).toBeTruthy();
        expect(ids.has(event.id)).toBe(false);
        ids.add(event.id);
        expect(event.title).toBeTruthy();
        expect(event.date).toBeTruthy();
        expect(Number.isFinite(event.year)).toBe(true);
        expect(event.description).toBeTruthy();
        expect(Number.isFinite(event.lat)).toBe(true);
        expect(Number.isFinite(event.lon)).toBe(true);
        expect(event.wikipediaTitle).toEqual(expect.any(String));

        const dateYear = event.date.match(/^-?\d{1,4}/)?.[0];
        expect(dateYear).toBeDefined();
        expect(event.year).toBe(Number(dateYear));
        expect(
          distanceKm(city.center, { lat: event.lat, lon: event.lon }),
        ).toBeLessThanOrEqual(city.radiusKm);
      }
    }
  });
});

describe("enabled city selection", () => {
  it("uses all cities for an unset or blank option", () => {
    expect(enabledCities(undefined)).toEqual(Object.values(cities));
    expect(enabledCities("  ")).toEqual(Object.values(cities));
  });

  it("returns selected cities in configuration order", () => {
    expect(enabledCities(" blois, tours , , orleans ").map((city) => city.id)).toEqual([
      "orleans",
      "tours",
      "blois",
    ]);
  });

  it("rejects unknown city IDs", () => {
    expect(() => enabledCities("orleans, unknown")).toThrow(
      "Unknown city id in CITIES: unknown",
    );
  });

  it("uses the configured default when enabled, otherwise the first enabled city", () => {
    expect(resolveDefaultCity(enabledCities(undefined), undefined).id).toBe(defaultCity);
    expect(resolveDefaultCity(enabledCities("blois,tours"), undefined).id).toBe("tours");
    expect(resolveDefaultCity(enabledCities("blois,tours"), "blois").id).toBe("blois");
  });

  it("rejects a configured default that is not enabled", () => {
    expect(() => resolveDefaultCity(enabledCities("tours"), "orleans")).toThrow(
      "DEFAULT_CITY is not enabled: orleans",
    );
  });
});

describe("city landmark matching", () => {
  async function locate(cityId: "tours" | "blois", title: string, description = "") {
    const city = cities[cityId];
    const gazetteers: LocationGazetteers = {
      city,
      communes: [
        {
          nom: city.name,
          code:
            city.gazetteer.source === "fr-geo-api"
              ? `${city.gazetteer.departmentCode}000`
              : `${city.id}-city`,
          centre: {
            type: "Point",
            coordinates: [city.center.lon, city.center.lat],
          },
        } satisfies CommuneGazetteerEntry,
      ],
      landmarks: [],
    };
    return extractLocation(
      { title, link: "https://example.test/story", pubDate: "2025-01-01", description },
      gazetteers,
    );
  }

  it("matches a Tours landmark at its configured coordinates", async () => {
    const result = await locate("tours", "Travaux sur le Pont Wilson");

    expect(result).toMatchObject({
      name: "Pont Wilson",
      lat: 47.3991151,
      lon: 0.6852331,
      precision: "landmark",
    });
  });

  it("matches a Blois landmark at its configured coordinates", async () => {
    const result = await locate("blois", "La Maison de la Magie rouvre ses portes");

    expect(result).toMatchObject({
      name: "Maison de la Magie",
      lat: 47.5864318,
      lon: 1.3331262,
      precision: "landmark",
    });
  });

  it("prefers the new theatre alias over Halle aux grains", async () => {
    const result = await locate(
      "blois",
      "Nouveau théâtre de Blois : relance du vote…",
      "Le projet évoqué à la Halle aux grains.",
    );

    expect(result).toMatchObject({
      name: "nouveau théâtre de Blois",
      lat: 47.591069,
      lon: 1.335663,
      precision: "landmark",
    });
  });

  it("filters the Tours university entity and resolves the Tanneurs landmark", async () => {
    expect(
      placeEntityCandidates(["université de Tours"], [], cities.tours.landmarkStopwords),
    ).toEqual([]);

    const city = cities.tours;
    const result = await extractLocation(
      {
        title:
          "Après l'évacuation des Tanneurs, violente passe d'armes entre un syndicat et l'Université de Tours",
        link: "https://example.test/tours-article",
        pubDate: "2026-11-01T12:00:00.000Z",
        description: "",
      },
      {
        city,
        communes: [
          {
            nom: city.name,
            code: "37261",
            centre: {
              type: "Point",
              coordinates: [city.center.lon, city.center.lat],
            },
          },
        ],
        landmarks: [],
      },
      undefined,
      { entities: ["université de Tours"] },
    );

    expect(result).toMatchObject({
      name: "site des Tanneurs",
      lat: 47.3963425,
      lon: 0.6816572,
      precision: "landmark",
    });
  });
});
