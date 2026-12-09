import type { City } from "../src/shared/cities";
import { distanceKm } from "./events";
import { languageRules, type LanguageRules } from "./languages";

export type LocationPrecision = "street" | "landmark" | "commune";

export interface RssItem {
  title: string;
  link: string;
  pubDate: string;
  description: string;
}

export interface NewsProperties {
  id: string;
  category: "news";
  title: string;
  summary: string;
  url: string;
  source: string;
  published: string;
  locationName: string;
  precision: LocationPrecision;
}

export interface NewsFeature {
  type: "Feature";
  id: string;
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: NewsProperties;
}

export interface NewsCollection {
  type: "FeatureCollection";
  updatedAt: string;
  features: NewsFeature[];
}

export interface CommuneGazetteerEntry {
  nom: string;
  code: string;
  centre: {
    type: "Point";
    coordinates: [number, number];
  };
  population?: number;
}

export interface Landmark {
  title: string;
  lat: number;
  lon: number;
}

export interface NominatimPlaceResult {
  lat: number;
  lon: number;
  category: string;
  name?: string;
}

export interface LocationGazetteers {
  city: City;
  communes: CommuneGazetteerEntry[];
  landmarks: Landmark[];
}

export interface GeocodeResult {
  lat: number;
  lon: number;
  score: number;
  postcode: string;
  name?: string;
}

export type Geocode = (candidate: string, commune: string) => Promise<GeocodeResult | undefined>;

const COMMON_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  copy: "©",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  Egrave: "È",
  ecirc: "ê",
  Ecirc: "Ê",
  agrave: "à",
  Agrave: "À",
  acirc: "â",
  Acirc: "Â",
  auml: "ä",
  Auml: "Ä",
  ocirc: "ô",
  Ocirc: "Ô",
  ouml: "ö",
  Ouml: "Ö",
  ugrave: "ù",
  Ugrave: "Ù",
  ucirc: "û",
  Ucirc: "Û",
  uuml: "ü",
  Uuml: "Ü",
  ccedil: "ç",
  Ccedil: "Ç",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  quot: '"',
  gt: ">",
  lt: "<",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  laquo: "«",
  raquo: "»",
  euro: "€",
  deg: "°",
  reg: "®",
  trade: "™",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]+);/gi, (entity, code: string) => {
    if (code.startsWith("#")) {
      const hexadecimal = code[1]?.toLowerCase() === "x";
      const number = Number.parseInt(code.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (Number.isSafeInteger(number) && number >= 0 && number <= 0x10ffff) {
        try {
          return String.fromCodePoint(number);
        } catch {
          return entity;
        }
      }
      return entity;
    }
    return COMMON_ENTITIES[code] ?? COMMON_ENTITIES[code.toLowerCase()] ?? entity;
  });
}

function plainText(value: string): string {
  return decodeEntities(
    decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1"))
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\u00a0/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function articleExcerpt(html: string): string {
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/i);
  const content = article?.[1] ?? html;
  const paragraphs = [...content.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)]
    .map((match) => plainText(match[1] ?? ""))
    .filter((paragraph) => Array.from(paragraph).length >= 80)
    .slice(0, 6)
    .join(" ");
  return truncateSummary(paragraphs, 3000);
}

function readElement(xml: string, name: string): string {
  const match = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}\\s*>`, "i"));
  return match?.[1] ?? "";
}

export function parseRss(xml: string): RssItem[] {
  const blocks = xml.match(/<item\b[\s\S]*?<\/item\s*>/gi) ?? [];
  const items: RssItem[] = [];

  for (const block of blocks) {
    const title = plainText(readElement(block, "title"));
    const link = plainText(readElement(block, "link"));
    const rawDate = plainText(readElement(block, "pubDate"));
    const timestamp = Date.parse(rawDate);
    if (!title || !link || !Number.isFinite(timestamp)) continue;

    items.push({
      title,
      link,
      pubDate: new Date(timestamp).toISOString(),
      description: plainText(readElement(block, "description")),
    });
  }

  return items;
}

export function isAllowedFeedLink(link: string, allowedHosts: string[]): boolean {
  try {
    const url = new URL(link);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    return allowedHosts.some((host) => {
      const allowedHost = host.trim().toLowerCase().replace(/\.$/, "");
      return (
        allowedHost.length > 0 &&
        (hostname === allowedHost || hostname.endsWith(`.${allowedHost}`))
      );
    });
  } catch {
    return false;
  }
}

function foldAccents(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘ʼ]/gu, "'");
}

function normalizeInsensitive(value: string): string {
  return foldAccents(value).toLocaleLowerCase("fr");
}

function normalizeApostrophes(value: string): string {
  return value.replace(/[’‘ʼ]/gu, "'");
}

interface NominatimSearchResult {
  lat?: unknown;
  lon?: unknown;
  category?: unknown;
  name?: unknown;
  boundingbox?: unknown;
  address?: unknown;
}

function hasSmallNominatimBoundingBox(boundingbox: unknown): boolean {
  if (boundingbox === undefined) return true;
  if (!Array.isArray(boundingbox) || boundingbox.length !== 4) return false;
  const [south, north, west, east] = boundingbox.map(Number);
  if (![south, north, west, east].every(Number.isFinite) || south > north || west > east) {
    return false;
  }
  return distanceKm({ lat: south, lon: west }, { lat: north, lon: east }) <= 5;
}

export function parseNominatimResult(
  value: unknown,
  expectedCommune?: string,
): NominatimPlaceResult | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as NominatimSearchResult;
  const lat = Number(candidate.lat);
  const lon = Number(candidate.lon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    typeof candidate.category !== "string" ||
    !candidate.category ||
    !hasSmallNominatimBoundingBox(candidate.boundingbox)
  ) {
    return undefined;
  }

  if (expectedCommune) {
    if (!candidate.address || typeof candidate.address !== "object") return undefined;
    const address = candidate.address as Record<string, unknown>;
    const matchesCommune = [
      "city",
      "town",
      "village",
      "municipality",
      "suburb",
      "city_district",
      "borough",
    ].some(
      (key) =>
        typeof address[key] === "string" &&
        normalizeInsensitive(address[key]) === normalizeInsensitive(expectedCommune),
    );
    if (!matchesCommune) return undefined;
  }

  return {
    lat,
    lon,
    category: candidate.category,
    ...(typeof candidate.name === "string" ? { name: candidate.name } : {}),
  };
}

const letterOrNumber = /^[\p{L}\p{N}]$/u;

function codePointBefore(source: string, index: number): string {
  const previousCodeUnit = source.charCodeAt(index - 1);
  if (previousCodeUnit >= 0xdc00 && previousCodeUnit <= 0xdfff && index >= 2) {
    const firstCodeUnit = source.charCodeAt(index - 2);
    if (firstCodeUnit >= 0xd800 && firstCodeUnit <= 0xdbff) {
      return source.slice(index - 2, index);
    }
  }
  return source[index - 1] ?? "";
}

function codePointAt(source: string, index: number): string {
  const firstCodeUnit = source.charCodeAt(index);
  if (firstCodeUnit >= 0xd800 && firstCodeUnit <= 0xdbff && index + 1 < source.length) {
    const secondCodeUnit = source.charCodeAt(index + 1);
    if (secondCodeUnit >= 0xdc00 && secondCodeUnit <= 0xdfff) {
      return source.slice(index, index + 2);
    }
  }
  return source[index] ?? "";
}

function containsWholeWord(source: string, target: string): boolean {
  if (!target) return false;

  let from = 0;
  while (true) {
    const position = source.indexOf(target, from);
    if (position === -1) return false;

    const afterPosition = position + target.length;
    const before = position === 0 ? "" : codePointBefore(source, position);
    const after = afterPosition === source.length ? "" : codePointAt(source, afterPosition);
    if (
      (position === 0 || !letterOrNumber.test(before)) &&
      (afterPosition === source.length || !letterOrNumber.test(after))
    ) {
      return true;
    }
    from = position + 1;
  }
}

export function hasWholeWord(text: string, word: string, caseSensitive: boolean): boolean {
  const source = caseSensitive ? normalizeApostrophes(text) : normalizeInsensitive(text);
  const target = caseSensitive ? normalizeApostrophes(word) : normalizeInsensitive(word);
  return containsWholeWord(source, target);
}

interface LandmarkMatcher {
  landmark: Landmark;
  caseSensitive: boolean;
  target: string;
  indexToken?: string;
}

const landmarkMatchers = new WeakMap<LocationGazetteers, LandmarkMatcher[]>();

function getLandmarkMatchers(
  gazetteers: LocationGazetteers,
  rules: LanguageRules,
): LandmarkMatcher[] {
  const cached = landmarkMatchers.get(gazetteers);
  if (cached) return cached;

  const stopwords = new Set(gazetteers.city.landmarkStopwords.map(normalizeInsensitive));
  const communeNames = new Set(gazetteers.communes.map((commune) => normalizeInsensitive(commune.nom)));
  const landmarks = gazetteers.landmarks
    .filter(
      (landmark) =>
        Array.from(landmark.title).length >= 6 &&
        !communeNames.has(normalizeInsensitive(landmark.title)) &&
        !stopwords.has(normalizeInsensitive(landmark.title)),
    )
    .sort((first, second) => Array.from(second.title).length - Array.from(first.title).length);
  const matchers = landmarks.map((landmark): LandmarkMatcher => {
    const caseSensitive = rules.landmarkCaseSensitive(landmark.title);
    const target = caseSensitive
      ? normalizeApostrophes(landmark.title)
      : normalizeInsensitive(landmark.title);
    const tokens = target.match(/[\p{L}\p{N}]+/gu) ?? [];
    const indexToken = tokens.reduce(
      (longest, token) =>
        !longest || Array.from(token).length > Array.from(longest).length ? token : longest,
      "",
    );
    return { landmark, caseSensitive, target, ...(indexToken ? { indexToken } : {}) };
  });
  landmarkMatchers.set(gazetteers, matchers);
  return matchers;
}

function findGazetteerLandmark(
  text: string,
  gazetteers: LocationGazetteers,
  rules: LanguageRules,
): Landmark | undefined {
  const matchers = getLandmarkMatchers(gazetteers, rules);
  const sensitiveText = normalizeApostrophes(text);
  const insensitiveText = normalizeInsensitive(text);
  const sensitiveTokens = new Set(sensitiveText.match(/[\p{L}\p{N}]+/gu) ?? []);
  const insensitiveTokens = new Set(insensitiveText.match(/[\p{L}\p{N}]+/gu) ?? []);
  return matchers.find((matcher) => {
    const source = matcher.caseSensitive ? sensitiveText : insensitiveText;
    const tokens = matcher.caseSensitive ? sensitiveTokens : insensitiveTokens;
    return (
      (!matcher.indexToken || tokens.has(matcher.indexToken)) &&
      containsWholeWord(source, matcher.target)
    );
  })?.landmark;
}

export function placeEntityCandidates(
  entities: string[],
  communes: string[],
  stopwords: string[] = [],
  rules: LanguageRules = languageRules("fr"),
): { kind: "place" | "commune"; name: string }[] {
  const seen = new Set<string>();
  const candidates: { kind: "place" | "commune"; name: string }[] = [];
  const communeNames = new Set(communes.map(normalizeInsensitive));
  const normalizedStopwords = new Set(stopwords.map(normalizeInsensitive));

  for (const entity of entities) {
    if (/[\t\r\n]/u.test(entity)) continue;
    const name = entity.replace(/\s+/gu, " ").trim();
    if (!name || Array.from(name).length > 80) continue;
    const normalized = normalizeInsensitive(name);
    if (seen.has(normalized) || normalizedStopwords.has(normalized)) continue;
    seen.add(normalized);
    if (communeNames.has(normalized)) {
      candidates.push({ kind: "commune", name });
    } else if (rules.isPlaceEntity(normalized)) {
      candidates.push({ kind: "place", name });
    }
  }
  return candidates;
}

function slugify(value: string): string {
  return normalizeInsensitive(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function communeFromUrl(
  link: string,
  communes: CommuneGazetteerEntry[],
): CommuneGazetteerEntry | undefined {
  try {
    const segments = new Set(
      new URL(link).pathname
        .split("/")
        .filter(Boolean)
        .map((segment) => {
          try {
            return slugify(decodeURIComponent(segment));
          } catch {
            return slugify(segment);
          }
        }),
    );
    return communes.find((commune) => segments.has(slugify(commune.nom)));
  } catch {
    return undefined;
  }
}

function communesFromUrlSlug(
  link: string,
  communes: CommuneGazetteerEntry[],
): CommuneGazetteerEntry[] {
  try {
    const segments = new Set(
      new URL(link).pathname
        .split("/")
        .filter(Boolean)
        .map((segment) => {
          try {
            return slugify(decodeURIComponent(segment));
          } catch {
            return slugify(segment);
          }
        }),
    );
    return communes.filter((commune) => {
      const slug = slugify(commune.nom);
      return [...segments].some((segment) => segment === slug || segment.startsWith(`${slug}-`));
    });
  } catch {
    return [];
  }
}

function matchingCommunes(
  item: RssItem,
  gazetteers: LocationGazetteers,
): CommuneGazetteerEntry[] {
  const text = `${item.title} ${item.description}`;
  const withinRadius = gazetteers.communes.filter((commune) => {
    const [lon, lat] = commune.centre.coordinates;
    return (
      distanceKm(gazetteers.city.center, { lat, lon }) <= gazetteers.city.newsRadiusKm
    );
  });
  const matches = withinRadius.filter((commune) => hasWholeWord(text, commune.nom, true));
  const urlMatch = communeFromUrl(item.link, withinRadius);
  if (urlMatch && !matches.some((match) => match.code === urlMatch.code)) matches.push(urlMatch);

  return matches.sort((first, second) => {
    const firstIsCity = normalizeInsensitive(first.nom) === normalizeInsensitive(gazetteers.city.name);
    const secondIsCity = normalizeInsensitive(second.nom) === normalizeInsensitive(gazetteers.city.name);
    if (firstIsCity !== secondIsCity) return firstIsCity ? 1 : -1;
    return second.nom.length - first.nom.length;
  });
}

function matchingMentionedCommunes(
  item: RssItem,
  gazetteers: LocationGazetteers,
): CommuneGazetteerEntry[] {
  const text = `${item.title} ${item.description}`;
  return gazetteers.communes
    .filter((commune) => {
      const [lon, lat] = commune.centre.coordinates;
      return (
        distanceKm(gazetteers.city.center, { lat, lon }) <= gazetteers.city.newsRadiusKm &&
        hasWholeWord(text, commune.nom, true)
      );
    })
    .sort((first, second) => {
      const firstIsCity = normalizeInsensitive(first.nom) === normalizeInsensitive(gazetteers.city.name);
      const secondIsCity = normalizeInsensitive(second.nom) === normalizeInsensitive(gazetteers.city.name);
      if (firstIsCity !== secondIsCity) return firstIsCity ? 1 : -1;
      return second.nom.length - first.nom.length;
    });
}

function matchingArticleCommunes(
  item: RssItem,
  gazetteers: LocationGazetteers,
): CommuneGazetteerEntry[] {
  const text = `${item.title} ${item.description}`;
  const communes = [...gazetteers.communes];
  const cityCommune =
    communes.find(
      (commune) => normalizeInsensitive(commune.nom) === normalizeInsensitive(gazetteers.city.name),
    ) ??
    ({
      nom: gazetteers.city.name,
      code: `${gazetteers.city.id}-city`,
      centre: {
        type: "Point",
        coordinates: [gazetteers.city.center.lon, gazetteers.city.center.lat],
      },
    } satisfies CommuneGazetteerEntry);
  if (!communes.some((commune) => normalizeInsensitive(commune.nom) === normalizeInsensitive(cityCommune.nom))) {
    communes.push(cityCommune);
  }

  const urlMatches = communesFromUrlSlug(item.link, communes);
  const matches = communes.filter((commune) => hasWholeWord(text, commune.nom, false));
  for (const urlMatch of urlMatches) {
    if (!matches.some((commune) => commune.code === urlMatch.code)) matches.push(urlMatch);
  }

  return matches.sort((first, second) => {
    const firstIsCity = normalizeInsensitive(first.nom) === normalizeInsensitive(gazetteers.city.name);
    const secondIsCity = normalizeInsensitive(second.nom) === normalizeInsensitive(gazetteers.city.name);
    const firstIsUrl = urlMatches.some((commune) => commune.code === first.code);
    const secondIsUrl = urlMatches.some((commune) => commune.code === second.code);
    const firstRank = firstIsUrl ? (firstIsCity ? 2 : 0) : (firstIsCity ? 3 : 1);
    const secondRank = secondIsUrl ? (secondIsCity ? 2 : 0) : (secondIsCity ? 3 : 1);
    return firstRank - secondRank || second.nom.length - first.nom.length;
  });
}

function communeIsWithinNewsRadius(
  commune: CommuneGazetteerEntry,
  gazetteers: LocationGazetteers,
): boolean {
  if (normalizeInsensitive(commune.nom) === normalizeInsensitive(gazetteers.city.name)) {
    return true;
  }
  const [lon, lat] = commune.centre.coordinates;
  return distanceKm(gazetteers.city.center, { lat, lon }) <= gazetteers.city.newsRadiusKm;
}

export function hasOnlyOutOfRadiusCommunes(
  item: RssItem,
  gazetteers: LocationGazetteers,
): boolean {
  const matches = matchingArticleCommunes(item, gazetteers);
  return matches.length > 0 && !matches.some((commune) => communeIsWithinNewsRadius(commune, gazetteers));
}

export async function extractLocation(
  item: RssItem,
  gazetteers: LocationGazetteers,
  geocode: Geocode = async () => undefined,
  extra?: {
    entities?: string[];
    geocodePlace?: (
      name: string,
      commune?: string,
    ) => Promise<{ lat: number; lon: number; category: string } | undefined>;
  },
): Promise<{ name: string; lat: number; lon: number; precision: LocationPrecision } | undefined> {
  const text = `${item.title} ${item.description}`;
  const rules = languageRules(gazetteers.city.lang);
  const articleCommunes = extra ? matchingArticleCommunes(item, gazetteers) : [];
  const localArticleCommunes = articleCommunes.filter((commune) =>
    communeIsWithinNewsRadius(commune, gazetteers),
  );
  if (extra && articleCommunes.length > 0 && localArticleCommunes.length === 0) return undefined;

  const entityCommuneNames = extra
    ? gazetteers.communes
        .filter(
          (commune) =>
            normalizeInsensitive(commune.nom) !== normalizeInsensitive(gazetteers.city.name),
        )
        .map((commune) => commune.nom)
    : [];
  const entityCandidates = extra
    ? placeEntityCandidates(
        extra.entities ?? [],
        entityCommuneNames,
        gazetteers.city.landmarkStopwords,
        rules,
      )
    : [];
  const entityCommunes = entityCandidates
    .filter(({ kind }) => kind === "commune")
    .map((candidate) =>
      gazetteers.communes.find(
        (commune) => normalizeInsensitive(commune.nom) === normalizeInsensitive(candidate.name),
      ),
    )
    .filter((commune): commune is CommuneGazetteerEntry => commune !== undefined);
  const firstLocalEntityCommune = entityCommunes.find((commune) =>
    communeIsWithinNewsRadius(commune, gazetteers),
  );
  const firstEntityCommune = entityCommunes[0];
  const scopeCommune =
    localArticleCommunes[0] ?? firstLocalEntityCommune ?? firstEntityCommune;
  const communeMatches = matchingCommunes(item, gazetteers);
  const street = rules.streetCandidate(text);
  if (street) {
    const communeHint = communeMatches[0]?.nom ?? gazetteers.city.name;
    const result = await geocode(street, communeHint);
    const streetName = result?.name?.split(/[,;]|\s+\d{5}\b/u, 1)[0]?.trim();
    if (
      result &&
      streetName &&
      hasWholeWord(text, streetName, false) &&
      (gazetteers.city.gazetteer.source !== "fr-geo-api" ||
        result.postcode.startsWith(gazetteers.city.gazetteer.departmentCode)) &&
      result.score >= 0.5 &&
      distanceKm(gazetteers.city.center, { lat: result.lat, lon: result.lon }) <=
        gazetteers.city.newsRadiusKm
    ) {
      return {
        name: result.name ?? street,
        lat: result.lat,
        lon: result.lon,
        precision: "street",
      };
    }
  }

  const matchedAlias = gazetteers.city.newsLandmarks
    .flatMap((landmark) => landmark.names.map((name) => ({ landmark, name })))
    .sort(
      (first, second) =>
        Array.from(second.name).length - Array.from(first.name).length,
    )
    .find(({ name }) => hasWholeWord(text, name, false));
  if (matchedAlias) {
    return {
      name: matchedAlias.landmark.names[0],
      lat: matchedAlias.landmark.lat,
      lon: matchedAlias.landmark.lon,
      precision: "landmark",
    };
  }

  if (extra) {
    for (const candidate of entityCandidates.filter(({ kind }) => kind === "place")) {
      const normalizedName = normalizeInsensitive(candidate.name);
      const alias = gazetteers.city.newsLandmarks.find((landmark) =>
        landmark.names.some((name) => normalizeInsensitive(name) === normalizedName),
      );
      if (alias) {
        return {
          name: candidate.name,
          lat: alias.lat,
          lon: alias.lon,
          precision: "landmark",
        };
      }
      const landmark = gazetteers.landmarks.find(
        (place) => normalizeInsensitive(place.title) === normalizedName,
      );
      if (landmark) {
        return {
          name: candidate.name,
          lat: landmark.lat,
          lon: landmark.lon,
          precision: "landmark",
        };
      }
      const result = await extra.geocodePlace?.(candidate.name, scopeCommune?.nom);
      if (
        result &&
        distanceKm(gazetteers.city.center, { lat: result.lat, lon: result.lon }) <=
          gazetteers.city.newsRadiusKm
      ) {
        return {
          name: candidate.name,
          lat: result.lat,
          lon: result.lon,
          precision: result.category === "highway" ? "street" : "landmark",
        };
      }
    }
  }

  const landmark = findGazetteerLandmark(text, gazetteers, rules);
  if (landmark) {
    return {
      name: landmark.title,
      lat: landmark.lat,
      lon: landmark.lon,
      precision: "landmark",
    };
  }

  const slugCommune = extra
    ? communesFromUrlSlug(item.link, gazetteers.communes).find((candidate) =>
        communeIsWithinNewsRadius(candidate, gazetteers),
      )
    : undefined;
  const commune =
    extra === undefined
      ? communeMatches[0]
      : slugCommune ?? matchingMentionedCommunes(item, gazetteers)[0];
  if (commune) return locationFromCommune(commune, gazetteers);

  if (extra) {
    const communeNames = gazetteers.communes
      .filter(
        (candidate) =>
          normalizeInsensitive(candidate.nom) !== normalizeInsensitive(gazetteers.city.name),
      )
      .map((candidate) => candidate.nom);
    const entityCommune = placeEntityCandidates(
      extra.entities ?? [],
      communeNames,
      gazetteers.city.landmarkStopwords,
      rules,
    )
      .filter((candidate) => candidate.kind === "commune")
      .map((candidate) =>
        gazetteers.communes.find(
          (candidateCommune) =>
            normalizeInsensitive(candidateCommune.nom) === normalizeInsensitive(candidate.name),
        ),
      )
      .find((candidate) => {
        if (!candidate) return false;
        const [lon, lat] = candidate.centre.coordinates;
        return distanceKm(gazetteers.city.center, { lat, lon }) <= gazetteers.city.newsRadiusKm;
      });
    if (entityCommune) return locationFromCommune(entityCommune, gazetteers);
    const withinRadius = gazetteers.communes.filter((candidate) => {
      const [lon, lat] = candidate.centre.coordinates;
      return distanceKm(gazetteers.city.center, { lat, lon }) <= gazetteers.city.newsRadiusKm;
    });
    const urlCommune = communesFromUrlSlug(item.link, withinRadius).sort((first, second) => {
      const firstIsCity = normalizeInsensitive(first.nom) === normalizeInsensitive(gazetteers.city.name);
      const secondIsCity = normalizeInsensitive(second.nom) === normalizeInsensitive(gazetteers.city.name);
      if (firstIsCity !== secondIsCity) return firstIsCity ? 1 : -1;
      return second.nom.length - first.nom.length;
    })[0];
    if (urlCommune) return locationFromCommune(urlCommune, gazetteers);
    return undefined;
  }
  return undefined;
}

function locationFromCommune(
  commune: CommuneGazetteerEntry,
  gazetteers: LocationGazetteers,
): { name: string; lat: number; lon: number; precision: LocationPrecision } {
  if (normalizeInsensitive(commune.nom) === normalizeInsensitive(gazetteers.city.name)) {
    return {
      name: commune.nom,
      ...gazetteers.city.center,
      precision: "commune",
    };
  }
  const [lon, lat] = commune.centre.coordinates;
  return { name: commune.nom, lat, lon, precision: "commune" };
}

export function stableNewsId(link: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < link.length; index += 1) {
    hash ^= link.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `news-${(hash >>> 0).toString(16)}`;
}

export function truncateSummary(value: string, maximumLength = 280): string {
  const characters = Array.from(value);
  if (characters.length <= maximumLength) return value;
  return `${characters.slice(0, maximumLength - 1).join("").trimEnd()}…`;
}
