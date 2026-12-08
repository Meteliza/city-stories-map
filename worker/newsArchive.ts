import type { NewsFeature } from "./news";

export interface NewsQuery {
  from?: string;
  to?: string;
  bbox?: [west: number, south: number, east: number, north: number];
  limit: number;
}

export interface NewsArchive {
  upsert(cityId: string, features: NewsFeature[]): Promise<void>;
  remove(cityId: string, ids: string[]): Promise<void>;
  query(cityId: string, query: NewsQuery): Promise<NewsFeature[]>;
}

export function normalizeInclusiveTo(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return new Date(Date.parse(value) + 86_400_000 - 1).toISOString();
  }
  return value;
}

export function parseNewsQuery(params: URLSearchParams): NewsQuery | { error: string } {
  const from = params.get("from") ?? undefined;
  if (from !== undefined && !Number.isFinite(Date.parse(from))) {
    return { error: "Invalid from date" };
  }
  const to = params.get("to") ?? undefined;
  if (to !== undefined && !Number.isFinite(Date.parse(to))) {
    return { error: "Invalid to date" };
  }

  let bbox: NewsQuery["bbox"];
  const bboxValue = params.get("bbox");
  if (bboxValue !== null) {
    const parts = bboxValue.split(",");
    const values = parts.map((part) => Number(part.trim()));
    if (
      parts.length !== 4 ||
      parts.some((part) => part.trim() === "") ||
      !values.every(Number.isFinite) ||
      values[0] < -180 ||
      values[0] > 180 ||
      values[2] < -180 ||
      values[2] > 180 ||
      values[1] < -90 ||
      values[1] > 90 ||
      values[3] < -90 ||
      values[3] > 90 ||
      values[0] >= values[2] ||
      values[1] >= values[3]
    ) {
      return { error: "Invalid bbox" };
    }
    bbox = [values[0], values[1], values[2], values[3]];
  }

  let limit = 500;
  const limitValue = params.get("limit");
  if (limitValue !== null) {
    const parsed = Number(limitValue);
    if (limitValue.trim() === "" || !Number.isInteger(parsed)) {
      return { error: "Invalid limit" };
    }
    limit = Math.max(1, Math.min(2000, parsed));
  }

  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    ...(bbox ? { bbox } : {}),
    limit,
  };
}

export function filterNewsFeatures(
  features: NewsFeature[],
  query: NewsQuery,
): NewsFeature[] {
  const from = query.from === undefined ? undefined : Date.parse(query.from);
  const to = query.to === undefined ? undefined : Date.parse(normalizeInclusiveTo(query.to));
  return features
    .filter((feature) => {
      const published = Date.parse(feature.properties.published);
      if (
        (from !== undefined && (!Number.isFinite(published) || published < from)) ||
        (to !== undefined && (!Number.isFinite(published) || published > to))
      ) {
        return false;
      }
      if (query.bbox) {
        const [west, south, east, north] = query.bbox;
        const [longitude, latitude] = feature.geometry.coordinates;
        if (longitude < west || longitude > east || latitude < south || latitude > north) {
          return false;
        }
      }
      return true;
    })
    .sort((first, second) => {
      const firstDate = Date.parse(first.properties.published);
      const secondDate = Date.parse(second.properties.published);
      if (!Number.isFinite(firstDate)) return Number.isFinite(secondDate) ? 1 : 0;
      if (!Number.isFinite(secondDate)) return -1;
      return secondDate - firstDate;
    })
    .slice(0, query.limit);
}

export function hasArchiveFilter(query: NewsQuery): boolean {
  return query.from !== undefined || query.to !== undefined || query.bbox !== undefined;
}
