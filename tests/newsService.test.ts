import { afterEach, describe, expect, it, vi } from "vitest";
import { cities, type City } from "../src/shared/cities";
import { stableNewsId, type NewsFeature } from "../worker/news";
import { getCommunes, refreshNews } from "../worker/newsService";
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

function rss(title: string, published: string, link = storyUrl): string {
  return `<rss><channel><item>
    <title>${title}</title>
    <link>${link}</link>
    <pubDate>${published}</pubDate>
    <description>Local news article</description>
  </item></channel></rss>`;
}

function requestUrl(input: RequestInfo | URL): URL {
  return input instanceof Request ? new URL(input.url) : new URL(input.toString());
}

function stubFetch(
  title: string,
  published: string,
  options: {
    articleRedirects?: Record<string, string>;
    nlpEntities?: string[];
    redirectedFeedUrl?: string;
  } = {},
) {
  const fetchStub = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input);
    if (url.hostname === "feed.test" || url.hostname === "good-feed.test") {
      const link = url.hostname === "good-feed.test" ? "https://example.test/story-2" : storyUrl;
      const response = new Response(rss(title, published, link), { status: 200 });
      if (url.hostname === "feed.test" && options.redirectedFeedUrl) {
        Object.defineProperties(response, {
          redirected: { value: true },
          url: { value: options.redirectedFeedUrl },
        });
      }
      return response;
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
    if (url.hostname === "example.test" || url.hostname.endsWith(".example.test")) {
      const location = options.articleRedirects?.[url.href];
      if (location) return new Response(null, { status: 302, headers: { Location: location } });
      return new Response("<article><p>Article text for extraction.</p></article>", { status: 200 });
    }
    if (url.hostname === "nlp.test") {
      return new Response(JSON.stringify({ entities: options.nlpEntities ?? [] }), { status: 200 });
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

function storedEntities(kv: ReturnType<typeof makeKv>): string[] {
  const stored = kv.values.get("news:orleans") as
    | { items: { entities?: string[] }[] }
    | undefined;
  return stored?.items[0]?.entities ?? [];
}

async function refreshWithNlp(kv: ReturnType<typeof makeKv>) {
  return refreshNews(
    testCity(),
    kv as unknown as KVNamespace,
    async () => ({ type: "FeatureCollection", features: [] }),
    { nlpUrl: "https://nlp.test" },
    new Date("2025-01-03T12:00:00.000Z"),
  );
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

describe("refreshNews feed redirects", () => {
  it("skips feeds redirected to another path without breaking other feeds", async () => {
    const fetchStub = stubFetch("Actualités à Orléans", "Fri, 03 Jan 2025 12:00:00 GMT", {
      redirectedFeedUrl: "https://feed.test/actu/rss",
    });
    const city = {
      ...testCity(),
      newsFeeds: [
        ...testCity().newsFeeds,
        {
          id: "good",
          name: "Healthy feed",
          url: "https://good-feed.test/rss",
          linkHosts: ["example.test"],
        },
      ],
    };
    const kv = makeKv();

    const collection = await refreshNews(
      city,
      kv as unknown as KVNamespace,
      async () => ({ type: "FeatureCollection", features: [] }),
      {},
      new Date("2025-01-03T12:00:00.000Z"),
    );

    expect(collection.features).toHaveLength(1);
    expect(collection.features[0].properties).toMatchObject({
      title: "Actualités à Orléans",
      url: "https://example.test/story-2",
      source: "Healthy feed",
    });
    expect(fetchStub.mock.calls.some(([input]) => requestUrl(input).hostname === "good-feed.test"))
      .toBe(true);
  });
});

describe("Wikidata commune loading", () => {
  it("parses QIDs, labels, populations, and WKT coordinates", async () => {
    const fetchStub = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = requestUrl(input);
      expect(url.hostname).toBe("query.wikidata.org");
      return new Response(
        JSON.stringify({
          results: {
            bindings: [
              {
                item: { value: "http://www.wikidata.org/entity/Q123" },
                itemLabel: { value: "Friedrichshain" },
                c: { value: "Point(13.45 52.515)" },
                population: { value: "125000" },
              },
              {
                item: { value: "http://www.wikidata.org/entity/Q999" },
                itemLabel: { value: "Q999" },
                c: { value: "Point(13.4 52.5)" },
                population: { value: "1000" },
              },
            ],
          },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchStub);
    const kv = makeKv();

    const entries = await getCommunes(cities.berlin, kv as unknown as KVNamespace);

    expect(entries).toEqual([
      {
        nom: "Friedrichshain",
        code: "Q123",
        centre: { type: "Point", coordinates: [13.45, 52.515] },
        population: 125000,
      },
    ]);
    expect(kv.values.get("communes:wikidata:berlin")).toEqual(entries);
    const endpoint = requestUrl(fetchStub.mock.calls[0]![0]);
    expect(endpoint.searchParams.get("query")).toContain('Point(13.405 52.52)');
    expect(endpoint.searchParams.get("query")).toContain('radius "60"');
    expect(endpoint.searchParams.get("query")).toContain('"de,en"');
    expect(fetchStub.mock.calls[0]?.[1]?.headers).toMatchObject({
      "User-Agent": expect.stringContaining("CityStoriesMap"),
    });
  });
});

describe("non-French Nominatim street geocoding", () => {
  it("uses the city's country code and geocodes streets without NLP", async () => {
    const city = {
      ...cities.berlin,
      newsFeeds: [
        {
          id: "test",
          name: "Berlin test feed",
          url: "https://feed.test/rss",
          linkHosts: ["example.test"],
        },
      ],
    };
    const requests: URL[] = [];
    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      requests.push(url);
      if (url.hostname === "query.wikidata.org") {
        return new Response(JSON.stringify({ results: { bindings: [] } }));
      }
      if (url.hostname === "feed.test") {
        return new Response(
          rss("Sperrung der Friedrichstraße", "Fri, 03 Jan 2025 12:00:00 GMT"),
        );
      }
      if (url.hostname === "nominatim.test") {
        return new Response(
          JSON.stringify([
            {
              lat: "52.51",
              lon: "13.4",
              category: "tourism",
              name: "Landmark",
              address: { city: "Berlin" },
            },
            {
              lat: "52.52",
              lon: "13.42",
              category: "highway",
              name: "Friedrichstraße",
              address: { city: "Berlin" },
            },
          ]),
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchStub);
    const kv = makeKv();

    const collection = await refreshNews(
      city,
      kv as unknown as KVNamespace,
      async () => ({ type: "FeatureCollection", features: [] }),
      { nominatimUrl: "https://nominatim.test", nominatimMinIntervalMs: "1" },
      new Date("2025-01-03T12:00:00.000Z"),
    );

    expect(collection.features[0]?.properties).toMatchObject({
      locationName: "Friedrichstraße",
      precision: "street",
    });
    expect(collection.features[0]?.geometry.coordinates).toEqual([13.42, 52.52]);
    const nominatimUrl = requests.find((url) => url.hostname === "nominatim.test");
    expect(nominatimUrl?.searchParams.get("countrycodes")).toBe("de");
    expect(nominatimUrl?.searchParams.get("limit")).toBe("5");
    expect([...kv.values.keys()].some((key) => key.endsWith(":highway"))).toBe(true);
    expect(fetchStub.mock.calls.find(([input]) => requestUrl(input).hostname === "feed.test"))
      .toBeDefined();
  });

  it("does not use non-highway Nominatim results as street locations", async () => {
    const city = {
      ...cities.berlin,
      newsFeeds: [
        {
          id: "test",
          name: "Berlin test feed",
          url: "https://feed.test/rss",
          linkHosts: ["example.test"],
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.hostname === "query.wikidata.org") {
          return new Response(JSON.stringify({ results: { bindings: [] } }));
        }
        if (url.hostname === "feed.test") {
          return new Response(
            rss("Sperrung der Friedrichstraße", "Fri, 03 Jan 2025 12:00:00 GMT"),
          );
        }
        if (url.hostname === "nominatim.test") {
          return new Response(
            JSON.stringify([
              {
                lat: "52.52",
                lon: "13.42",
                category: "amenity",
                name: "Friedrichstraße",
                address: { city: "Berlin" },
              },
            ]),
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const collection = await refreshNews(
      city,
      makeKv() as unknown as KVNamespace,
      async () => ({ type: "FeatureCollection", features: [] }),
      { nominatimUrl: "https://nominatim.test", nominatimMinIntervalMs: "1" },
      new Date("2025-01-03T12:00:00.000Z"),
    );

    expect(collection.features).toHaveLength(0);
  });

  it("scopes Nominatim cache entries by city when no commune is supplied", async () => {
    const berlinCities = ["berlin-one", "berlin-two"].map((id) => ({
      ...cities.berlin,
      id,
      newsFeeds: [
        {
          id: "test",
          name: "Berlin test feed",
          url: "https://feed.test/rss",
          linkHosts: ["example.test"],
        },
      ],
    }));
    const nominatimRequests: URL[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = requestUrl(input);
        if (url.hostname === "query.wikidata.org") {
          return new Response(JSON.stringify({ results: { bindings: [] } }));
        }
        if (url.hostname === "feed.test") {
          return new Response(rss("Meldung am Olympiastadion", "Fri, 03 Jan 2025 12:00:00 GMT"));
        }
        if (url.hostname === "example.test") {
          return new Response("<article><p>Article text for extraction.</p></article>");
        }
        if (url.hostname === "nlp.test") {
          return new Response(JSON.stringify({ entities: ["Olympiastadion"] }));
        }
        if (url.hostname === "nominatim.test") {
          nominatimRequests.push(url);
          return new Response(
            JSON.stringify([
              {
                lat: "52.51",
                lon: "13.4",
                category: "tourism",
                name: "Olympiastadion",
              },
            ]),
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const kv = makeKv();
    for (const city of berlinCities) {
      await refreshNews(
        city,
        kv as unknown as KVNamespace,
        async () => ({ type: "FeatureCollection", features: [] }),
        {
          nlpUrl: "https://nlp.test",
          nominatimUrl: "https://nominatim.test",
          nominatimMinIntervalMs: "1",
        },
        new Date("2025-01-03T12:00:00.000Z"),
      );
    }

    expect(nominatimRequests).toHaveLength(2);
    expect(nominatimRequests.map((url) => url.searchParams.get("q"))).toEqual([
      "Olympiastadion",
      "Olympiastadion",
    ]);
  });
});

describe("article NLP language", () => {
  it("sends the city's language to the NLP service", async () => {
    const fetchStub = stubFetch("Lokales aus Berlin", "Fri, 03 Jan 2025 12:00:00 GMT", {
      nlpEntities: ["Friedrichshain"],
    });
    const city = {
      ...cities.berlin,
      newsFeeds: [
        {
          id: "test",
          name: "Berlin test feed",
          url: "https://feed.test/rss",
          linkHosts: ["example.test"],
        },
      ],
    };

    await refreshNews(
      city,
      makeKv() as unknown as KVNamespace,
      async () => ({ type: "FeatureCollection", features: [] }),
      { nlpUrl: "https://nlp.test", nominatimMinIntervalMs: "1" },
      new Date("2025-01-03T12:00:00.000Z"),
    );

    const request = fetchStub.mock.calls.find(
      ([input]) => requestUrl(input).hostname === "nlp.test",
    );
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({ lang: "de" });
  });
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

describe("refreshNews article redirect handling", () => {
  it("follows redirects to allowed publisher hosts and extracts entities", async () => {
    const redirectedUrl = "https://articles.example.test/story-1";
    const fetchStub = stubFetch("Actualités à Orléans", "Fri, 03 Jan 2025 12:00:00 GMT", {
      articleRedirects: { [storyUrl]: redirectedUrl },
      nlpEntities: ["article-entity"],
    });
    const kv = makeKv();

    await refreshWithNlp(kv);

    const articleCalls = fetchStub.mock.calls.filter(([input]) => {
      const { hostname } = requestUrl(input);
      return hostname === "example.test" || hostname.endsWith(".example.test");
    });
    expect(articleCalls.map(([input]) => requestUrl(input).href)).toEqual([
      storyUrl,
      redirectedUrl,
    ]);
    expect(articleCalls.map(([, init]) => init?.redirect)).toEqual(["manual", "manual"]);
    expect(storedEntities(kv)).toEqual(["article-entity"]);
  });

  it("rejects redirects to loopback before making the second request", async () => {
    const fetchStub = stubFetch("Actualités à Orléans", "Fri, 03 Jan 2025 12:00:00 GMT", {
      articleRedirects: { [storyUrl]: "http://127.0.0.1/" },
      nlpEntities: ["must-not-be-returned"],
    });
    const kv = makeKv();

    await refreshWithNlp(kv);

    expect(fetchStub.mock.calls.filter(([input]) => requestUrl(input).hostname === "127.0.0.1"))
      .toHaveLength(0);
    expect(storedEntities(kv)).toEqual([]);
  });

  it("stops after three allowed redirect hops", async () => {
    const redirectUrls = [
      storyUrl,
      "https://one.example.test/story-1",
      "https://two.example.test/story-1",
      "https://three.example.test/story-1",
      "https://four.example.test/story-1",
    ];
    const articleRedirects = Object.fromEntries(
      redirectUrls.slice(0, -1).map((url, index) => [url, redirectUrls[index + 1]!]),
    );
    const fetchStub = stubFetch("Actualités à Orléans", "Fri, 03 Jan 2025 12:00:00 GMT", {
      articleRedirects,
      nlpEntities: ["must-not-be-returned"],
    });
    const kv = makeKv();

    await refreshWithNlp(kv);

    const articleCalls = fetchStub.mock.calls.filter(([input]) =>
      requestUrl(input).hostname.endsWith(".example.test") ||
      requestUrl(input).hostname === "example.test",
    );
    expect(articleCalls.map(([input]) => requestUrl(input).href)).toEqual(redirectUrls.slice(0, 4));
    expect(fetchStub.mock.calls.some(([input]) => requestUrl(input).hostname === "nlp.test")).toBe(
      false,
    );
    expect(storedEntities(kv)).toEqual([]);
  });
});
