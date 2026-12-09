import {
  cities,
  enabledCities,
  resolveDefaultCity,
} from "../src/shared/cities";
import type { City } from "../src/shared/cities";
import bloisHistory from "./data/blois-history.json";
import orleansHistory from "./data/orleans-history.json";
import toursHistory from "./data/tours-history.json";
import {
  curatedEventsToFeatures,
  mergeEventFeatures,
  wikidataEventsToFeatures,
  type CuratedEvent,
} from "./events";
import { rowsToFeatureCollection, type PlacesCollection, type WikidataRow } from "./features";
import { eventsQuery } from "./eventsQuery";
import {
  filterNewsFeatures,
  hasArchiveFilter,
  parseNewsQuery,
  type NewsArchive,
} from "./newsArchive";
import { getNews, refreshNews, type RefreshNewsOptions } from "./newsService";
import { placesQuery } from "./query";

export interface Env {
  ASSETS: Fetcher;
  NEWS: KVNamespace;
  NEWS_ARCHIVE?: NewsArchive;
  CITIES?: string;
  DEFAULT_CITY?: string;
  NLP_URL?: string;
  NOMINATIM_URL?: string;
  NOMINATIM_MIN_INTERVAL_MS?: string;
  NOMINATIM_MAX_LOOKUPS?: string;
  NEWS_RETENTION_DAYS?: string;
  NEWS_MAX_ITEMS?: string;
}

interface WikidataResponse {
  results?: {
    bindings?: WikidataRow[];
  };
}

interface WikipediaResponse {
  title?: string;
  extract?: string;
  thumbnail?: { source?: string };
  content_urls?: { desktop?: { page?: string } };
}

const CACHE_TTL = 86_400;
const PLACES_CACHE_VERSION = "history-news-v4";
const WIKIDATA_USER_AGENT =
  "CityStoriesMap/0.1 (https://github.com/Meteliza/city-stories-map; qmuooo@gmail.com)";
const curatedHistory: Record<string, CuratedEvent[]> = {
  orleans: orleansHistory as CuratedEvent[],
  tours: toursHistory as CuratedEvent[],
  blois: bloisHistory as CuratedEvent[],
};

interface CitySelection {
  enabled: City[];
  default: City;
}

function citySelection(env: Env): CitySelection {
  const enabled = enabledCities(env.CITIES);
  return { enabled, default: resolveDefaultCity(enabled, env.DEFAULT_CITY) };
}

function newsRefreshOptions(env: Env): RefreshNewsOptions {
  return {
    nlpUrl: env.NLP_URL,
    nominatimUrl: env.NOMINATIM_URL,
    nominatimMinIntervalMs: env.NOMINATIM_MIN_INTERVAL_MS,
    nominatimMaxLookups: env.NOMINATIM_MAX_LOOKUPS,
    retentionDays: env.NEWS_RETENTION_DAYS,
    maxItems: env.NEWS_MAX_ITEMS,
    archive: env.NEWS_ARCHIVE,
  };
}

function jsonResponse(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${CACHE_TTL}`,
      ...headers,
    },
  });
}

function cacheKey(path: string, query: URLSearchParams): Request {
  const key = new URL("https://city-stories-map-cache.invalid");
  key.pathname = path;
  key.search = query.toString();
  return new Request(key.toString());
}

async function cached<T>(
  request: Request,
  query: URLSearchParams,
  load: () => Promise<T>,
): Promise<Response> {
  const cache = (caches as CacheStorage & { default: Cache }).default;
  const key = cacheKey(new URL(request.url).pathname, query);
  const existing = await cache.match(key);
  if (existing) return existing;

  const response = jsonResponse(await load());
  await cache.put(key, response.clone());
  return response;
}

function cityFor(requestUrl: URL, selection: CitySelection): City | undefined {
  const cityId = requestUrl.searchParams.get("city");
  return cityId === null
    ? selection.default
    : selection.enabled.find((city) => city.id === cityId);
}

async function queryWikidata(query: string): Promise<WikidataRow[]> {
  const endpoint = new URL("https://query.wikidata.org/sparql");
  endpoint.searchParams.set("query", query);
  const upstream = await fetch(endpoint, {
    headers: {
      Accept: "application/sparql-results+json",
      "User-Agent": WIKIDATA_USER_AGENT,
    },
  });
  if (!upstream.ok) throw new Error(`Wikidata returned HTTP ${upstream.status}`);

  const result = (await upstream.json()) as WikidataResponse;
  return result.results?.bindings ?? [];
}

async function loadPlacesData(city: City): Promise<PlacesCollection> {
  const placesSparql = placesQuery
    .replaceAll("{{LANG}}", city.lang)
    .replaceAll("{{LON}}", String(city.center.lon))
    .replaceAll("{{LAT}}", String(city.center.lat))
    .replaceAll("{{RADIUS_KM}}", String(city.radiusKm));
  const eventsSparql = eventsQuery
    .replaceAll("{{LANG}}", city.lang)
    .replaceAll("{{CITY_QID}}", city.wikidataId);
  const [placesResult, eventsResult] = await Promise.allSettled([
    queryWikidata(placesSparql),
    queryWikidata(eventsSparql),
  ]);
  if (placesResult.status === "rejected") throw placesResult.reason;

  const placeFeatures = rowsToFeatureCollection(placesResult.value);
  const wikidataEvents =
    eventsResult.status === "fulfilled"
      ? wikidataEventsToFeatures(eventsResult.value, city)
      : [];
  const curatedEvents = curatedEventsToFeatures(curatedHistory[city.id] ?? [], city.lang);
  return mergeEventFeatures(placeFeatures, wikidataEvents, curatedEvents);
}

async function getPlacesData(city: City): Promise<PlacesCollection> {
  const query = new URLSearchParams({ city: city.id, version: PLACES_CACHE_VERSION });
  const request = new Request(cacheKey("/api/places", query));
  const response = await cached(request, query, () => loadPlacesData(city));
  return (await response.json()) as PlacesCollection;
}

async function places(request: Request, selection: CitySelection): Promise<Response> {
  const url = new URL(request.url);
  const city = cityFor(url, selection);
  if (!city) return jsonResponse({ error: "Unknown city" }, 404, { "Cache-Control": "no-store" });

  const key = new URLSearchParams({ city: city.id, version: PLACES_CACHE_VERSION });
  try {
    return await cached(request, key, () => loadPlacesData(city));
  } catch (error) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Unable to load places" },
      502,
      { "Cache-Control": "no-store" },
    );
  }
}

async function news(
  request: Request,
  env: Env,
  selection: CitySelection,
): Promise<Response> {
  const url = new URL(request.url);
  const city = cityFor(url, selection);
  if (!city) return jsonResponse({ error: "Unknown city" }, 404, { "Cache-Control": "no-store" });
  const query = parseNewsQuery(url.searchParams);
  if ("error" in query) {
    return jsonResponse({ error: query.error }, 400, { "Cache-Control": "no-store" });
  }

  try {
    const collection = await getNews(
      city,
      env.NEWS,
      () => getPlacesData(city),
      newsRefreshOptions(env),
    );
    const features =
      env.NEWS_ARCHIVE && hasArchiveFilter(query)
        ? await env.NEWS_ARCHIVE.query(city.id, query)
        : filterNewsFeatures(collection.features, query);
    return jsonResponse(
      { type: "FeatureCollection", updatedAt: collection.updatedAt, features },
      200,
      { "Cache-Control": "public, max-age=600" },
    );
  } catch (error) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Unable to load news" },
      502,
      { "Cache-Control": "no-store" },
    );
  }
}

async function summary(request: Request, selection: CitySelection): Promise<Response> {
  const url = new URL(request.url);
  const city = cityFor(url, selection);
  if (!city) return jsonResponse({ error: "Unknown city" }, 404, { "Cache-Control": "no-store" });

  const title = url.searchParams.get("title")?.trim();
  if (!title || title.length > 300) {
    return jsonResponse({ error: "A title of 1–300 characters is required" }, 400, {
      "Cache-Control": "no-store",
    });
  }

  const key = new URLSearchParams({ city: city.id, title });
  try {
    return await cached(request, key, async () => {
      const endpoint = `https://${city.lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
      const upstream = await fetch(endpoint, {
        headers: { Accept: "application/json", "User-Agent": WIKIDATA_USER_AGENT },
      });
      if (!upstream.ok) throw new Error(`Wikipedia returned HTTP ${upstream.status}`);
      const data = (await upstream.json()) as WikipediaResponse;
      return {
        title: data.title ?? title,
        extract: data.extract ?? "",
        ...(data.thumbnail?.source ? { thumbnail: data.thumbnail.source } : {}),
        ...(data.content_urls?.desktop?.page ? { url: data.content_urls.desktop.page } : {}),
      };
    });
  } catch (error) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Unable to load Wikipedia summary" },
      502,
      { "Cache-Control": "no-store" },
    );
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      let selection: CitySelection;
      try {
        selection = citySelection(env);
      } catch (error) {
        return jsonResponse(
          { error: error instanceof Error ? error.message : "Invalid city configuration" },
          500,
          { "Cache-Control": "no-store" },
        );
      }
      if (request.method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "GET" });
      }
      if (url.pathname === "/api/cities") {
        return jsonResponse({
          defaultCity: selection.default.id,
          cities: selection.enabled.map((city) => city.id),
        }, 200, { "Cache-Control": "no-store" });
      }
      if (url.pathname === "/api/places") return places(request, selection);
      if (url.pathname === "/api/news") return news(request, env, selection);
      if (url.pathname === "/api/summary") return summary(request, selection);
      return jsonResponse({ error: "Not found" }, 404, { "Cache-Control": "no-store" });
    }
    return env.ASSETS.fetch(request);
  },
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    let selection: CitySelection;
    try {
      selection = citySelection(env);
    } catch (error) {
      console.error("Invalid city configuration", error);
      return;
    }
    const refreshes = selection.enabled
      .filter((city) => city.newsFeeds.length > 0)
      .map((city) => refreshNews(city, env.NEWS, () => getPlacesData(city), newsRefreshOptions(env)));
    ctx.waitUntil(Promise.allSettled(refreshes));
  },
};
