import { afterEach, describe, expect, it, vi } from "vitest";
import { cities, type City } from "../src/shared/cities";
import { stableNewsId, type NewsFeature } from "../worker/news";
import { refreshNews } from "../worker/newsService";
import type { NewsArchive } from "../worker/newsArchive";

declare global {
  interface KVNamespace {
    get<T = unknown>(key: string, type?: "json"): Promise<T | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  }
}

const storyUrl = "https://example.test/story-1";
const communes = [
  {
    nom: "Orléans",
    code: "45234",
    centre: { type: "Point", coordinates: [1.93, 47.84] },
  },
  {
    nom: "Amilly",
    code: "45004",
    centre: { type: "Point", coordinates: [2.7813, 47.9911] },
  },
];

function testCity(): City {
  return {
    ...cities.orleans,
    newsFeeds: [
      {
        id: "test",
        name: "Test feed",
        url: "https://feed.test/rss",
        linkHosts: ["example.test"],
      },
    ],
  };
}

function rss(title: string, published: string): string {
  return `<rss><channel><item>
    <title>${title}</title>
    <link>${storyUrl}</link>
    <pubDate>${published}</pubDate>
    <description>Local news article</description>
  </item></channel></rss>`;
}

function stubFetch(title: string, published: string) {
  const fetchStub = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
    const url = input instanceof Request ? new URL(input.url) : new URL(input.toString());
    if (url.hostname === "feed.test") {
      return new Response(rss(title, published), { status: 200 });
    }
    if (url.hostname === "geo.api.gouv.fr") {
      return new Response(JSON.stringify(communes), { status: 200 });
    }
    if (url.hostname === "api-adresse.data.gouv.fr") {
      return new Response(
        JSON.stringify({
          features: [
            {
              geometry: { coordinates: [1.91, 47.9] },
              properties: {
                label: "Rue de la République, Orléans",
                postcode: "45000",
                score: 0.95,
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.hostname === "example.test") {
      return new Response("<article><p>Article text for extraction.</p></article>", { status: 200 });
    }
    if (url.hostname === "nlp.test") {
      return new Response(JSON.stringify({ entities: [] }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchStub);
  return fetchStub;
}

function makeKv(initialNews?: unknown) {
  const values = new Map<string, unknown>();
  if (initialNews !== undefined) values.set("news:orleans", initialNews);
  return {
    values,
    async get<T>(key: string): Promise<T | null> {
      return (values.get(key) as T | undefined) ?? null;
    },
    async put(key: string, value: string): Promise<void> {
      values.set(key, JSON.parse(value));
    },
  };
}

function makeArchive() {
  return {
    upsert: vi.fn(async (_cityId: string, _features: NewsFeature[]) => {}),
    remove: vi.fn(async (_cityId: string, _ids: string[]) => {}),
    query: vi.fn(async () => []),
  } satisfies NewsArchive;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("refreshNews archive synchronization", () => {
  it("archives located items excluded from the KV retention window", async () => {
    stubFetch("Fermeture rue de la République à Orléans", "Mon, 01 Jan 2024 12:00:00 GMT");
    const kv = makeKv();
    const archive = makeArchive();
    const collection = await refreshNews(
      testCity(),
      kv as unknown as KVNamespace,
      async () => ({ type: "FeatureCollection", features: [] }),
      { archive, retentionDays: "1", maxItems: "1" },
      new Date("2025-01-03T12:00:00.000Z"),
    );

    expect(collection.features).toHaveLength(0);
    expect(archive.upsert).toHaveBeenCalledOnce();
    expect(archive.upsert.mock.calls[0][0]).toBe("orleans");
    expect(archive.upsert.mock.calls[0][1]).toHaveLength(1);
    expect(archive.upsert.mock.calls[0][1][0]).toMatchObject({
      id: stableNewsId(storyUrl),
      properties: { title: "Fermeture rue de la République à Orléans" },
    });
    expect(archive.remove).toHaveBeenCalledWith("orleans", []);
  });

  it("does not remove a distant stored story that is re-added by RSS", async () => {
    const id = stableNewsId(storyUrl);
    const kv = makeKv({
      version: 2,
      updatedAt: "2025-01-02T12:00:00.000Z",
      items: [
        {
          id,
          category: "news",
          title: "Actualités à Amilly",
          summary: "Amilly",
          url: storyUrl,
          source: "Test feed",
          published: "2025-01-02T12:00:00.000Z",
          locationName: "Amilly",
          precision: "commune",
          lat: 47.9911,
          lon: 2.7813,
          entities: [],
        },
      ],
    });
    stubFetch("Fermeture rue de la République à Orléans", "Fri, 03 Jan 2025 12:00:00 GMT");
    const archive = makeArchive();
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    const collection = await refreshNews(
      testCity(),
      kv as unknown as KVNamespace,
      async () => ({ type: "FeatureCollection", features: [] }),
      { archive, nlpUrl: "https://nlp.test" },
      new Date("2025-01-03T12:00:00.000Z"),
    );

    expect(collection.features).toHaveLength(1);
    expect(collection.features[0].id).toBe(id);
    expect(archive.remove).toHaveBeenCalledWith("orleans", []);
    expect(infoSpy).toHaveBeenCalledWith(
      "News refresh orleans: dropped 0 items with only out-of-radius communes",
    );
  });
});
