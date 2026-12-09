import type { City } from "../src/shared/cities";
import type { PlacesCollection, PlaceFeature, WikidataRow } from "./features";
import { parseCoordinates, parseYear } from "./features";

export interface CuratedEvent {
  id: string;
  title: string;
  date: string;
  year: number;
  description: string;
  lat: number;
  lon: number;
  approximate?: boolean;
  wikipediaTitle?: string;
}

function valueOf(row: WikidataRow, key: string): string | undefined {
  const value = row[key]?.value?.trim();
  return value || undefined;
}

function qidOf(value: string): string {
  const match = value.match(/\/entity\/(Q\d+)$/);
  return match?.[1] ?? value;
}

function wikipediaInfo(value: string | undefined): { title?: string; url?: string } {
  if (!value) return {};
  try {
    const url = new URL(value);
    const articlePath = url.pathname.match(/^\/wiki\/(.+)$/);
    if (!articlePath) return { url: value };
    return {
      title: decodeURIComponent(articlePath[1]).replaceAll("_", " "),
      url: value,
    };
  } catch {
    return { url: value };
  }
}

export function distanceKm(
  first: { lat: number; lon: number },
  second: { lat: number; lon: number },
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(second.lat - first.lat);
  const longitudeDelta = toRadians(second.lon - first.lon);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(toRadians(first.lat)) *
      Math.cos(toRadians(second.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function eventFeature(
  id: string,
  title: string,
  description: string | undefined,
  coordinates: [number, number],
  date: string | undefined,
  wikipedia: { title?: string; url?: string },
  source: "wikidata",
  approximate: boolean,
): PlaceFeature {
  const year = parseYear(date);
  const dateOnly = wikidataDateOnly(date);
  return {
    type: "Feature",
    id,
    geometry: { type: "Point", coordinates },
    properties: {
      id,
      title,
      category: "event",
      ...(description ? { description } : {}),
      ...(year !== undefined ? { year } : {}),
      ...(dateOnly ? { date: dateOnly } : {}),
      ...(approximate ? { approximate: true } : {}),
      ...(wikipedia.title ? { wikipediaTitle: wikipedia.title } : {}),
      ...(wikipedia.url ? { wikipediaUrl: wikipedia.url } : {}),
      wikidataUrl: `https://www.wikidata.org/wiki/${encodeURIComponent(id)}`,
      source,
    },
  };
}

function wikidataDateOnly(date: string | undefined): string | undefined {
  const match = date?.match(/^([+-]?\d{4,6})(?:-(\d{2})(?:-(\d{2}))?)?/);
  if (!match) return date?.slice(0, 10);
  const [, year, month, day] = match;
  if (!month) return year;
  if (month === "01" && day === "01") return year;
  if (day === "01") return `${year}-${month}`;
  return day ? `${year}-${month}-${day}` : `${year}-${month}`;
}

export function wikidataEventsToFeatures(rows: WikidataRow[], city: City): PlaceFeature[] {
  const seen = new Set<string>();
  const features: PlaceFeature[] = [];
  const maximumDistance = city.radiusKm * 3;

  for (const row of rows) {
    const itemValue = valueOf(row, "item");
    if (!itemValue) continue;
    const id = qidOf(itemValue);
    if (seen.has(id)) continue;
    seen.add(id);

    const rawPrimary = valueOf(row, "coord");
    const primary = parseCoordinates(rawPrimary);
    const location = parseCoordinates(valueOf(row, "locCoord"));
    const center = { lat: city.center.lat, lon: city.center.lon };
    const primaryIsLocal = Boolean(
      primary &&
      distanceKm(center, { lat: primary[1], lon: primary[0] }) <= maximumDistance,
    );
    const locationIsLocal = Boolean(
      location &&
      distanceKm(center, { lat: location[1], lon: location[0] }) <= maximumDistance,
    );
    const coordinates = rawPrimary
      ? primaryIsLocal
        ? primary
        : undefined
      : locationIsLocal
        ? location
        : undefined;
    if (!coordinates) continue;

    const date = valueOf(row, "date");
    const wikipedia = wikipediaInfo(valueOf(row, "wp"));
    features.push(
      eventFeature(
        id,
        valueOf(row, "itemLabel") ?? id,
        valueOf(row, "itemDescription"),
        coordinates,
        date,
        wikipedia,
        "wikidata",
        !rawPrimary && locationIsLocal,
      ),
    );
  }

  return features;
}

export function curatedEventsToFeatures(events: CuratedEvent[], lang = "fr"): PlaceFeature[] {
  return events.map((event) => {
    const wikipediaUrl = event.wikipediaTitle
      ? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(event.wikipediaTitle.replaceAll(" ", "_"))}`
      : undefined;
    return {
      type: "Feature",
      id: event.id,
      geometry: { type: "Point", coordinates: [event.lon, event.lat] },
      properties: {
        id: event.id,
        title: event.title,
        category: "event",
        description: event.description,
        year: event.year,
        date: event.date,
        ...(event.approximate ? { approximate: true } : {}),
        ...(event.wikipediaTitle ? { wikipediaTitle: event.wikipediaTitle } : {}),
        ...(wikipediaUrl ? { wikipediaUrl } : {}),
        source: "curated",
      },
    };
  });
}

function normalizeTitle(title: string | undefined): string | undefined {
  return title?.replaceAll("_", " ").trim().toLocaleLowerCase("fr");
}

export function mergeEventFeatures(
  places: PlacesCollection,
  wikidataEvents: PlaceFeature[],
  curatedEvents: PlaceFeature[],
): PlacesCollection {
  const existingEventIds = new Set(
    places.features
      .filter((feature) => feature.properties.category === "event")
      .map((feature) => feature.properties.id),
  );
  const curatedTitles = new Set(
    curatedEvents
      .map((feature) => normalizeTitle(feature.properties.wikipediaTitle))
      .filter((title): title is string => title !== undefined),
  );
  const seenWikidataIds = new Set<string>();
  const filteredWikidataEvents = wikidataEvents.filter((feature) => {
    const properties = feature.properties;
    if (existingEventIds.has(properties.id) || seenWikidataIds.has(properties.id)) return false;
    seenWikidataIds.add(properties.id);
    return !curatedTitles.has(normalizeTitle(properties.wikipediaTitle) ?? "");
  });
  const filteredPlaceFeatures = places.features.filter((feature) => {
    if (feature.properties.category !== "event") return true;
    return !curatedTitles.has(normalizeTitle(feature.properties.wikipediaTitle) ?? "");
  });

  return {
    type: "FeatureCollection",
    features: [...filteredPlaceFeatures, ...curatedEvents, ...filteredWikidataEvents],
  };
}
