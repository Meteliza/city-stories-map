import type { City } from "../src/shared/cities";
import type { PlacesCollection } from "./features";
import {
  extractLocation,
  isAllowedFeedLink,
  parseRss,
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
  type RssItem,
} from "./news";

interface StoredNewsItem extends NewsProperties {
  lat: number;
  lon: number;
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

const DAY_SECONDS = 24 * 60 * 60;
const NEWS_RETENTION_MS = 60 * DAY_SECONDS * 1000;
const NEWS_DATA_VERSION = 2;
const NEWS_USER_AGENT =
  "Mozilla/5.0 (compatible; CityStoriesMap/0.1; +https://github.com/Meteliza/city-stories-map)";

function newsKey(city: City): string {
  return `news:${city.id}`;
}

async function getCommunes(
  city: City,
  kv: KVNamespace,
): Promise<CommuneGazetteerEntry[]> {
  const key = `communes:${city.departmentCode}`;
  const cached = await kv.get<CommuneGazetteerEntry[]>(key, "json");
  if (cached) return cached;

  const endpoint = new URL(
    `https://geo.api.gouv.fr/departements/${encodeURIComponent(city.departmentCode)}/communes`,
  );
  endpoint.searchParams.set("fields", "nom,code,centre,population");
  const response = await fetch(endpoint);
  if (!response.ok) throw new Error(`Geo API returned HTTP ${response.status}`);
  const raw = (await response.json()) as CommuneGazetteerEntry[];
  const communes = raw.filter(
    (commune) =>
      commune.nom &&
      commune.code &&
      Array.isArray(commune.centre?.coordinates) &&
      commune.centre.coordinates.length === 2,
  );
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

async function fetchFeed(url: string): Promise<string> {
  const headers = {
    Accept: "application/rss+xml, application/xml, text/xml",
    "User-Agent": NEWS_USER_AGENT,
  };
  let response = await fetch(url, { headers });
  if (response.status === 403) {
    response = await fetch(url, { headers: { ...headers, "User-Agent": "Mozilla/5.0" } });
  }
  if (!response.ok) throw new Error(`RSS feed returned HTTP ${response.status}`);
  return response.text();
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
  const geocode = makeGeocoder(city, kv);
  const items = new Map<string, StoredNewsItem>(
    (storedValue?.items ?? []).map((item) => [item.id, item]),
  );
  await Promise.all(
    [...items.values()].map(async (item) => {
      const location = await extractLocation(
        {
          title: item.title,
          link: item.url,
          pubDate: item.published,
          description: item.summary,
        },
        gazetteers,
        geocode,
      );
      if (!location) {
        items.delete(item.id);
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
        const location = await extractLocation(item, gazetteers, geocode);
        if (!location) return;
        const id = stableNewsId(item.link);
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
        };
        items.set(id, properties);
      }),
    ),
  );

  const cutoff = now.getTime() - NEWS_RETENTION_MS;
  const keptItems = [...items.values()]
    .filter((item) => Date.parse(item.published) >= cutoff)
    .sort((first, second) => Date.parse(second.published) - Date.parse(first.published))
    .slice(0, 500);
  const stored: StoredNews = {
    version: NEWS_DATA_VERSION,
    updatedAt: now.toISOString(),
    items: keptItems,
  };
  await kv.put(newsKey(city), JSON.stringify(stored));
  return asCollection(stored);
}

export async function getNews(
  city: City,
  kv: KVNamespace,
  loadPlaces: PlacesLoader,
): Promise<NewsCollection> {
  const stored = await kv.get<StoredNews>(newsKey(city), "json");
  if (!stored || stored.version !== NEWS_DATA_VERSION) {
    return refreshNews(city, kv, loadPlaces);
  }
  return asCollection(stored);
}
