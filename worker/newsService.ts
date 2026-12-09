import type { City } from "../src/shared/cities";
import { parseCoordinates, type PlacesCollection, type WikidataRow } from "./features";
import {
  articleExcerpt,
  extractLocation,
  hasOnlyOutOfRadiusCommunes,
  isAllowedFeedLink,
  parseRss,
  parseNominatimResult,
  placeEntityCandidates,
  stableNewsId,
  truncateSummary,
  type CommuneGazetteerEntry,
  type Geocode,
  type GeocodeResult,
  type Landmark,
  type LocationGazetteers,
  type NewsCollection,
  type NewsFeature,
  type NewsProperties,
  type NominatimPlaceResult,
  type RssItem,
} from "./news";
import type { NewsArchive } from "./newsArchive";

interface StoredNewsItem extends NewsProperties {
  lat: number;
  lon: number;
  entities?: string[];
}

interface StoredNews {
  version: number;
  updatedAt: string;
  items: StoredNewsItem[];
}

interface CachedGeocode {
  result: GeocodeResult | null;
}

interface PlacesLoader {
  (): Promise<PlacesCollection>;
}

interface BanFeature {
  properties?: {
    label?: string;
    postcode?: string;
    score?: number;
  };
  geometry?: {
    coordinates?: [number, number];
  };
}

export interface RefreshNewsOptions {
  archive?: NewsArchive;
  nlpUrl?: string;
  nominatimUrl?: string;
  nominatimMinIntervalMs?: string;
  nominatimMaxLookups?: string;
  retentionDays?: string;
  maxItems?: string;
}

type PlaceGeocodeResult = NominatimPlaceResult;

interface CachedPlaceGeocode {
  result: PlaceGeocodeResult | null;
}

const DAY_SECONDS = 24 * 60 * 60;
const NEWS_DATA_VERSION = 2;
const NEWS_USER_AGENT =
  "Mozilla/5.0 (compatible; CityStoriesMap/0.1; +https://github.com/Meteliza/city-stories-map)";
const WIKIDATA_USER_AGENT =
  "CityStoriesMap/0.1 (https://github.com/Meteliza/city-stories-map; qmuooo@gmail.com)";
let nominatimLastRequestAt = 0;
let nominatimRequestQueue = Promise.resolve();

function normalizePlaceName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘ʼ]/gu, "'")
    .toLocaleLowerCase("fr")
    .replace(/\s+/gu, " ")
    .trim();
}

function newsKey(city: City): string {
  return `news:${city.id}`;
}

export async function getCommunes(
  city: City,
  kv: KVNamespace,
): Promise<CommuneGazetteerEntry[]> {
  const source = city.gazetteer;
  const key =
    source.source === "fr-geo-api"
      ? `communes:${source.departmentCode}`
      : `communes:wikidata:${city.id}`;
  const cached = await kv.get<CommuneGazetteerEntry[]>(key, "json");
  if (cached) return cached;

  let communes: CommuneGazetteerEntry[];
  if (source.source === "fr-geo-api") {
    const endpoint = new URL(
      `https://geo.api.gouv.fr/departements/${encodeURIComponent(source.departmentCode)}/communes`,
    );
    endpoint.searchParams.set("fields", "nom,code,centre,population");
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error(`Geo API returned HTTP ${response.status}`);
    const raw = (await response.json()) as CommuneGazetteerEntry[];
    communes = raw.filter(
      (commune) =>
        commune.nom &&
        commune.code &&
        Array.isArray(commune.centre?.coordinates) &&
        commune.centre.coordinates.length === 2,
    );
  } else {
    const sparql = `SELECT ?item ?itemLabel (SAMPLE(?coord) AS ?c) (MAX(?pop) AS ?population) WHERE {
  SERVICE wikibase:around { ?item wdt:P625 ?coord . bd:serviceParam wikibase:center "Point(${city.center.lon} ${city.center.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${city.newsRadiusKm * 2}" . }
  ?item wdt:P1082 ?pop . FILTER(?pop >= 1000)
  ?item wdt:P31/wdt:P279* wd:Q486972 .
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${city.lang},en". }
} GROUP BY ?item ?itemLabel`;
    const endpoint = new URL("https://query.wikidata.org/sparql");
    endpoint.searchParams.set("query", sparql);
    endpoint.searchParams.set("format", "json");
    const response = await fetch(endpoint, {
      headers: {
        Accept: "application/sparql-results+json",
        "User-Agent": WIKIDATA_USER_AGENT,
      },
    });
    if (!response.ok) throw new Error(`Wikidata returned HTTP ${response.status}`);
    const body = (await response.json()) as { results?: { bindings?: WikidataRow[] } };
    communes = (body.results?.bindings ?? []).flatMap((row) => {
      const code = row.item?.value?.match(/Q\d+$/u)?.[0];
      const nom = row.itemLabel?.value?.trim();
      const coordinates = parseCoordinates(row.c?.value);
      const population = Number(row.population?.value);
      if (
        !code ||
        !nom ||
        nom === code ||
        !coordinates ||
        !Number.isFinite(population) ||
        population < 1000
      ) {
        return [];
      }
      return [
        {
          nom,
          code,
          centre: { type: "Point", coordinates },
          population,
        },
      ];
    });
  }
  await kv.put(key, JSON.stringify(communes), { expirationTtl: 30 * DAY_SECONDS });
  return communes;
}

function makeGeocoder(city: City, kv: KVNamespace): Geocode {
  const requests = new Map<string, Promise<GeocodeResult | undefined>>();
  let banCallCount = 0;

  return (candidate, commune) => {
    const query = `${candidate} ${commune}`.trim();
    const key = `geo:${query}`;
    const pending = requests.get(key);
    if (pending) return pending;

    const operation = (async () => {
      const cached = await kv.get<CachedGeocode>(key, "json");
      if (cached) return cached.result ?? undefined;
      if (banCallCount >= 40) return undefined;
      banCallCount += 1;

      const endpoint = new URL("https://api-adresse.data.gouv.fr/search/");
      endpoint.searchParams.set("q", query);
      endpoint.searchParams.set("limit", "1");
      endpoint.searchParams.set("lat", String(city.center.lat));
      endpoint.searchParams.set("lon", String(city.center.lon));
      try {
        const response = await fetch(endpoint);
        if (!response.ok) return undefined;
        const body = (await response.json()) as { features?: BanFeature[] };
        const feature = body.features?.[0];
        const coordinates = feature?.geometry?.coordinates;
        const score = feature?.properties?.score;
        const postcode = feature?.properties?.postcode;
        if (
          !coordinates ||
          typeof score !== "number" ||
          typeof postcode !== "string" ||
          !Number.isFinite(coordinates[0]) ||
          !Number.isFinite(coordinates[1])
        ) {
          await kv.put(key, JSON.stringify({ result: null }), {
            expirationTtl: 30 * DAY_SECONDS,
          });
          return undefined;
        }

        const result: GeocodeResult = {
          lon: coordinates[0],
          lat: coordinates[1],
          score,
          postcode,
          ...(feature.properties?.label ? { name: feature.properties.label } : {}),
        };
        await kv.put(key, JSON.stringify({ result }), { expirationTtl: 30 * DAY_SECONDS });
        return result;
      } catch {
        return undefined;
      }
    })();
    requests.set(key, operation);
    return operation;
  };
}

function makeNominatimGeocoder(
  city: City,
  kv: KVNamespace,
  baseUrl: string,
  minIntervalMsOption: string | undefined,
  maxLookupsOption: string | undefined,
): (
  name: string,
  commune?: string,
  options?: { highwayOnly?: boolean },
) => Promise<PlaceGeocodeResult | undefined> {
  const requests = new Map<string, Promise<PlaceGeocodeResult | undefined>>();
  const minIntervalMs = positiveInteger(minIntervalMsOption, 15_000);
  const maxLookups = positiveInteger(maxLookupsOption, 10);
  let callCount = 0;

  return (name, commune, options) => {
    const highwayOnly = options?.highwayOnly === true;
    const normalizedName = normalizePlaceName(name);
    const normalizedCommune = commune ? normalizePlaceName(commune) : "";
    const key = `nominatim:${city.id}:${normalizedName}${normalizedCommune ? `, ${normalizedCommune}` : ""}${highwayOnly ? ":highway" : ""}`;
    const pending = requests.get(key);
    if (pending) return pending;

    const operation = (async () => {
      const cached = await kv.get<CachedPlaceGeocode>(key, "json");
      if (cached) return cached.result ?? undefined;
      if (callCount >= maxLookups) return undefined;
      callCount += 1;

      const scheduledRequest = nominatimRequestQueue.then(async () => {
        const delay = nominatimLastRequestAt + minIntervalMs - Date.now();
        if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
        nominatimLastRequestAt = Date.now();
      });
      nominatimRequestQueue = scheduledRequest.then(
        () => undefined,
        () => undefined,
      );
      await scheduledRequest;

      const centerLatitude = (city.center.lat * Math.PI) / 180;
      const latDelta = city.newsRadiusKm / 111;
      const lonDelta = city.newsRadiusKm / (111 * Math.cos(centerLatitude));
      const viewbox = [
        city.center.lon - lonDelta,
        city.center.lat + latDelta,
        city.center.lon + lonDelta,
        city.center.lat - latDelta,
      ].join(",");
      const endpoint = new URL(`${baseUrl.replace(/\/+$/u, "")}/search`);
      endpoint.searchParams.set("q", commune ? `${name}, ${commune}` : name);
      endpoint.searchParams.set("format", "jsonv2");
      endpoint.searchParams.set("limit", highwayOnly ? "5" : "1");
      endpoint.searchParams.set("viewbox", viewbox);
      endpoint.searchParams.set("bounded", "1");
      endpoint.searchParams.set("countrycodes", city.countryCode);
      if (commune) endpoint.searchParams.set("addressdetails", "1");

      try {
        const response = await fetch(endpoint, {
          headers: { "User-Agent": NEWS_USER_AGENT },
        });
        if (!response.ok) return undefined;
        const results = (await response.json()) as unknown[];
        const result = highwayOnly
          ? results
              .map((candidate) => parseNominatimResult(candidate, commune))
              .find((candidate) => candidate?.category === "highway") ?? null
          : parseNominatimResult(results[0], commune) ?? null;
        await kv.put(key, JSON.stringify({ result }), {
          expirationTtl: 30 * DAY_SECONDS,
        });
        return result ?? undefined;
      } catch {
        return undefined;
      }
    })();
    requests.set(key, operation);
    return operation;
  };
}

async function fetchFeed(url: string): Promise<string> {
  const headers = {
    Accept: "application/rss+xml, application/xml, text/xml",
    "User-Agent": NEWS_USER_AGENT,
  };
  let response = await fetch(url, { headers });
  if (response.status === 403) {
    response = await fetch(url, { headers: { ...headers, "User-Agent": "Mozilla/5.0" } });
  }
  if (response.redirected && new URL(response.url).pathname !== new URL(url).pathname) {
    throw new Error("feed redirected to " + response.url);
  }
  if (!response.ok) throw new Error(`RSS feed returned HTTP ${response.status}`);
  return response.text();
}

async function fetchArticleEntities(
  item: RssItem,
  nlpUrl: string,
  linkHosts: string[],
  lang: string,
): Promise<string[]> {
  try {
    let articleUrl = new URL(item.link);
    let redirectHops = 0;
    let excerpt: string;
    while (true) {
      const article = await fetch(articleUrl, {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "User-Agent": NEWS_USER_AGENT,
        },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (article.status >= 300 && article.status < 400) {
        const location = article.headers.get("Location");
        if (!location || redirectHops >= 3) return [];
        const nextUrl = new URL(location, articleUrl);
        if (!isAllowedFeedLink(nextUrl.href, linkHosts)) return [];
        articleUrl = nextUrl;
        redirectHops += 1;
        continue;
      }
      if (!article.ok) return [];
      excerpt = articleExcerpt(await article.text());
      break;
    }
    const endpoint = new URL(`${nlpUrl.replace(/\/+$/u, "")}/entities`);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `${item.title}. ${excerpt}`, lang }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { entities?: unknown };
    return Array.isArray(body.entities)
      ? body.entities.filter((entity): entity is string => typeof entity === "string")
      : [];
  } catch {
    return [];
  }
}

function featureFromStored(item: StoredNewsItem): NewsFeature {
  return {
    type: "Feature",
    id: item.id,
    geometry: { type: "Point", coordinates: [item.lon, item.lat] },
    properties: {
      id: item.id,
      category: "news",
      title: item.title,
      summary: item.summary,
      url: item.url,
      source: item.source,
      published: item.published,
      locationName: item.locationName,
      precision: item.precision,
    },
  };
}

function asCollection(stored: StoredNews): NewsCollection {
  return {
    type: "FeatureCollection",
    updatedAt: stored.updatedAt,
    features: stored.items.map(featureFromStored),
  };
}

async function currentPlaces(loader: PlacesLoader): Promise<PlacesCollection | undefined> {
  try {
    return await loader();
  } catch {
    return undefined;
  }
}

export async function refreshNews(
  city: City,
  kv: KVNamespace,
  loadPlaces: PlacesLoader,
  options: RefreshNewsOptions = {},
  now = new Date(),
): Promise<NewsCollection> {
  const [storedValue, communeResults, places] = await Promise.all([
    kv.get<StoredNews>(newsKey(city), "json"),
    getCommunes(city, kv).catch(() => []),
    currentPlaces(loadPlaces),
  ]);
  const gazetteers: LocationGazetteers = {
    city,
    communes: communeResults,
    landmarks: (places?.features ?? []).map((feature): Landmark => ({
      title: feature.properties.title,
      lon: feature.geometry.coordinates[0],
      lat: feature.geometry.coordinates[1],
    })),
  };
  const geocodePlace =
    options.nlpUrl || city.countryCode !== "fr"
      ? makeNominatimGeocoder(
        city,
        kv,
        options.nominatimUrl ?? "https://nominatim.openstreetmap.org",
        options.nominatimMinIntervalMs,
        options.nominatimMaxLookups,
      )
      : undefined;
  const geocode: Geocode =
    city.countryCode === "fr"
      ? makeGeocoder(city, kv)
      : async (candidate, commune) => {
          const result = await geocodePlace?.(candidate, commune, { highwayOnly: true });
          if (!result || result.category !== "highway") return undefined;
          return {
            lat: result.lat,
            lon: result.lon,
            score: 1,
            postcode: "",
            ...(result.name ? { name: result.name } : {}),
          };
        };
  const items = new Map<string, StoredNewsItem>(
    (storedValue?.items ?? []).map((item) => [item.id, item]),
  );
  const outOfAreaDropped = new Set<string>();
  await Promise.all(
    [...items.values()].map(async (item) => {
      const rssItem = {
        title: item.title,
        link: item.url,
        pubDate: item.published,
        description: item.summary,
      };
      const location = await extractLocation(
        rssItem,
        gazetteers,
        geocode,
        options.nlpUrl
          ? { entities: item.entities, geocodePlace }
          : undefined,
      );
      if (!location) {
        if (options.nlpUrl && hasOnlyOutOfRadiusCommunes(rssItem, gazetteers)) {
          items.delete(item.id);
          outOfAreaDropped.add(item.id);
        }
        return;
      }
      items.set(item.id, { ...item, ...location });
    }),
  );

  const feeds = await Promise.all(
    city.newsFeeds.map(async (feed) => {
      try {
        return {
          feed,
          items: parseRss(await fetchFeed(feed.url)).filter((item) =>
            isAllowedFeedLink(item.link, feed.linkHosts),
          ),
        };
      } catch {
        return { feed, items: [] as RssItem[] };
      }
    }),
  );

  await Promise.all(
    feeds.flatMap(({ feed, items: feedItems }) =>
      feedItems.map(async (item) => {
        const id = stableNewsId(item.link);
        const existing = items.get(id);
        const entities =
          options.nlpUrl && !existing
            ? await fetchArticleEntities(item, options.nlpUrl, feed.linkHosts, city.lang)
            : existing?.entities;
        const location = await extractLocation(
          item,
          gazetteers,
          geocode,
          options.nlpUrl ? { entities, geocodePlace } : undefined,
        );
        if (!location) {
          if (options.nlpUrl && hasOnlyOutOfRadiusCommunes(item, gazetteers)) {
            items.delete(id);
            outOfAreaDropped.add(id);
          }
          return;
        }
        const properties: StoredNewsItem = {
          id,
          category: "news",
          title: item.title,
          summary: truncateSummary(item.description),
          url: item.link,
          source: feed.name,
          published: item.pubDate,
          locationName: location.name,
          precision: location.precision,
          lat: location.lat,
          lon: location.lon,
          ...(entities ? { entities } : {}),
        };
        items.set(id, properties);
      }),
    ),
  );

  const droppedIds = [...outOfAreaDropped].filter((id) => !items.has(id));
  if (options.nlpUrl) {
    console.info(
      `News refresh ${city.id}: dropped ${droppedIds.length} items with only out-of-radius communes`,
    );
  }

  const retentionDays = positiveInteger(options.retentionDays, 60);
  const maxItems = positiveInteger(options.maxItems, 500);
  const cutoff = now.getTime() - retentionDays * DAY_SECONDS * 1000;
  const keptItems = [...items.values()]
    .filter((item) => Date.parse(item.published) >= cutoff)
    .sort((first, second) => Date.parse(second.published) - Date.parse(first.published))
    .slice(0, maxItems);
  const stored: StoredNews = {
    version: NEWS_DATA_VERSION,
    updatedAt: now.toISOString(),
    items: keptItems,
  };
  await kv.put(newsKey(city), JSON.stringify(stored));
  const collection = asCollection(stored);
  if (options.archive) {
    try {
      await options.archive.upsert(
        city.id,
        [...items.values()].map(featureFromStored),
      );
    } catch (error) {
      console.error(`News archive upsert failed for ${city.id}`, error);
    }
    try {
      await options.archive.remove(city.id, droppedIds);
    } catch (error) {
      console.error(`News archive removal failed for ${city.id}`, error);
    }
  }
  return collection;
}

export async function getNews(
  city: City,
  kv: KVNamespace,
  loadPlaces: PlacesLoader,
  options: RefreshNewsOptions = {},
): Promise<NewsCollection> {
  const stored = await kv.get<StoredNews>(newsKey(city), "json");
  if (!stored || stored.version !== NEWS_DATA_VERSION) {
    return refreshNews(city, kv, loadPlaces, options);
  }
  return asCollection(stored);
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}
