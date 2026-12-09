export type StoryCategory = "event" | "heritage" | "place";

export interface PlaceProperties {
  id: string;
  title: string;
  description?: string;
  category: StoryCategory;
  year?: number;
  image?: string;
  wikipediaTitle?: string;
  wikipediaUrl?: string;
  wikidataUrl?: string;
  date?: string;
  approximate?: boolean;
  source?: "wikidata" | "curated";
}

export interface PlaceFeature {
  type: "Feature";
  id: string;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: PlaceProperties;
}

export interface PlacesCollection {
  type: "FeatureCollection";
  features: PlaceFeature[];
}

export interface Binding {
  type?: string;
  value?: string;
}

export type WikidataRow = Record<string, Binding | undefined>;

const ADMIN_TYPES = new Set([
  "Q484170",
  "Q18524218",
  "Q702842",
  "Q6465",
  "Q36784",
  "Q15140023",
  "Q2785216",
  "Q3266850",
  "Q1852859",
]);

const EVENT_TYPES = new Set([
  "Q178561",
  "Q188055",
  "Q111161",
  "Q1190554",
  "Q1656682",
  "Q198",
  "Q645883",
]);

function valueOf(row: WikidataRow, key: string): string | undefined {
  const value = row[key]?.value?.trim();
  return value || undefined;
}

export function parseCoordinates(wkt: string | undefined): [number, number] | undefined {
  if (!wkt) return undefined;
  const match = wkt.match(
    /^\s*Point\s*\(\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s+([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*\)\s*$/i,
  );
  if (!match) return undefined;

  const longitude = Number(match[1]);
  const latitude = Number(match[2]);
  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    Math.abs(longitude) > 180 ||
    Math.abs(latitude) > 90
  ) {
    return undefined;
  }
  return [longitude, latitude];
}

export function parseYear(date: string | undefined): number | undefined {
  if (!date) return undefined;
  const match = date.match(/^\s*([+-]?\d{1,6})(?:-|T|$)/);
  if (!match) return undefined;
  const year = Number(match[1]);
  return Number.isSafeInteger(year) ? year : undefined;
}

function thumbnailUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.hostname === "commons.wikimedia.org" && url.pathname.startsWith("/wiki/Special:FilePath/")) {
      url.protocol = "https:";
      url.searchParams.set("width", "320");
      return url.toString();
    }
    return value;
  } catch {
    return undefined;
  }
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

function firstValue(rows: WikidataRow[], key: string): string | undefined {
  for (const row of rows) {
    const value = valueOf(row, key);
    if (value) return value;
  }
  return undefined;
}

function qidOf(value: string): string {
  const match = value.match(/\/entity\/(Q\d+)$/);
  return match?.[1] ?? value;
}

export function rowToFeature(rows: WikidataRow[]): PlaceFeature | undefined {
  if (rows.length === 0) return undefined;
  const itemValue = rows.map((row) => valueOf(row, "item")).find(Boolean);
  if (!itemValue) return undefined;
  const item = qidOf(itemValue);

  const types = new Set(
    rows
      .flatMap((row) => (valueOf(row, "types") ?? "").split(","))
      .map((type) => type.trim())
      .filter(Boolean),
  );
  if ([...types].some((type) => ADMIN_TYPES.has(type))) return undefined;

  const coordinates = parseCoordinates(firstValue(rows, "coord"));
  if (!coordinates) return undefined;

  const title = firstValue(rows, "itemLabel") ?? item;
  const description = firstValue(rows, "itemDescription");
  const article = wikipediaInfo(firstValue(rows, "article"));
  const category: StoryCategory = [...types].some((type) => EVENT_TYPES.has(type))
    ? "event"
    : firstValue(rows, "heritage")
      ? "heritage"
      : "place";
  const year =
    parseYear(firstValue(rows, "pointInTime")) ??
    parseYear(firstValue(rows, "startTime")) ??
    parseYear(firstValue(rows, "inception"));
  const image = thumbnailUrl(firstValue(rows, "image"));

  return {
    type: "Feature",
    id: item,
    geometry: { type: "Point", coordinates },
    properties: {
      id: item,
      title,
      ...(description ? { description } : {}),
      category,
      ...(year !== undefined ? { year } : {}),
      ...(image ? { image } : {}),
      ...(article.title ? { wikipediaTitle: article.title } : {}),
      ...(article.url ? { wikipediaUrl: article.url } : {}),
      wikidataUrl: `https://www.wikidata.org/wiki/${encodeURIComponent(item)}`,
    },
  };
}

export function rowsToFeatureCollection(rows: WikidataRow[]): PlacesCollection {
  const groupedRows = new Map<string, WikidataRow[]>();
  for (const row of rows) {
    const item = valueOf(row, "item");
    if (!item) continue;
    const group = groupedRows.get(item) ?? [];
    group.push(row);
    groupedRows.set(item, group);
  }

  const features = [...groupedRows.values()]
    .map(rowToFeature)
    .filter((feature): feature is PlaceFeature => feature !== undefined);
  return { type: "FeatureCollection", features };
}
