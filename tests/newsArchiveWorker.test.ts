import { describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../worker";
import type { NewsFeature } from "../worker/news";
import type { NewsArchive, NewsQuery } from "../worker/newsArchive";

declare global {
  interface KVNamespace {
    get<T = unknown>(key: string, type?: "json"): Promise<T | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  }

  interface Fetcher {
    fetch(request: Request): Promise<Response>;
  }

  interface ScheduledController {}

  interface ExecutionContext {
    waitUntil(promise: Promise<unknown>): void;
  }
}

const storedItem = {
  id: "news-kv",
  category: "news" as const,
  title: "Recent story",
  summary: "Summary",
  url: "https://example.test/recent",
  source: "Example",
  published: "2025-01-02T12:00:00.000Z",
  locationName: "Orléans",
  precision: "commune" as const,
  lat: 47.9,
  lon: 1.91,
};

const archiveFeature: NewsFeature = {
  type: "Feature",
  id: "news-archive",
  geometry: { type: "Point", coordinates: [1.92, 47.9] },
  properties: {
    id: "news-archive",
    category: "news",
    title: "Archived story",
    summary: "Archived summary",
    url: "https://example.test/archive",
    source: "Example",
    published: "2024-01-02T12:00:00.000Z",
    locationName: "Orléans",
    precision: "landmark",
  },
};

function setup() {
  const kv = {
    get: async <T>(key: string): Promise<T | null> =>
      (key === "news:orleans"
        ? {
            version: 2,
            updatedAt: "2025-01-03T12:00:00.000Z",
            items: [storedItem],
          }
        : null) as T | null,
    put: async () => undefined,
  };
  const archive: NewsArchive = {
    upsert: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    query: vi.fn(async (_cityId: string, _query: NewsQuery) => [archiveFeature]),
  };
  const env = {
    ASSETS: { fetch: async () => new Response() },
    NEWS: kv as unknown as KVNamespace,
    NEWS_ARCHIVE: archive,
  } as unknown as Env;
  return { archive, env };
}

describe("news archive Worker API", () => {
  it("queries the archive for a bbox filter and returns its features", async () => {
    const { archive, env } = setup();
    const response = await worker.fetch(
      new Request("https://map.test/api/news?city=orleans&bbox=1.89,47.89,1.93,47.91"),
      env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=600");
    expect(archive.query).toHaveBeenCalledWith("orleans", {
      bbox: [1.89, 47.89, 1.93, 47.91],
      limit: 500,
    });
    expect(await response.json()).toEqual({
      type: "FeatureCollection",
      updatedAt: "2025-01-03T12:00:00.000Z",
      features: [archiveFeature],
    });
  });

  it("returns KV features without querying the archive when no filter is given", async () => {
    const { archive, env } = setup();
    const response = await worker.fetch(
      new Request("https://map.test/api/news?city=orleans"),
      env,
    );

    expect(response.status).toBe(200);
    expect(archive.query).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      type: "FeatureCollection",
      updatedAt: "2025-01-03T12:00:00.000Z",
      features: [
        {
          id: "news-kv",
          properties: { title: "Recent story", locationName: "Orléans" },
        },
      ],
    });
  });

  it("returns 400 for an invalid bbox without querying the archive", async () => {
    const { archive, env } = setup();
    const response = await worker.fetch(
      new Request("https://map.test/api/news?city=orleans&bbox=1,2,3"),
      env,
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(archive.query).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  });
});
