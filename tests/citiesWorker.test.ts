import { afterEach, describe, expect, it, vi } from "vitest";
import { cities } from "../src/shared/cities";
import worker, { type Env } from "../worker/index";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeEnv(overrides: Partial<Env> = {}): Env {
  const values = new Map<string, unknown>();
  return {
    ASSETS: { fetch: async () => new Response() } as unknown as Fetcher,
    NEWS: {
      get: async <T>(key: string): Promise<T | null> => (values.get(key) as T | undefined) ?? null,
      put: async (key: string, value: string) => values.set(key, JSON.parse(value)),
    } as unknown as KVNamespace,
    ...overrides,
  };
}

describe("Worker city selection", () => {
  it("returns the enabled cities and default city", async () => {
    const response = await worker.fetch(
      new Request("https://example.test/api/cities"),
      makeEnv({ CITIES: "tours" }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ defaultCity: "tours", cities: ["tours"] });
    expect(response.headers.get("Cache-Control")).toContain("max-age=");
  });

  it("rejects a disabled city", async () => {
    const response = await worker.fetch(
      new Request("https://example.test/api/news?city=orleans"),
      makeEnv({ CITIES: "tours" }),
    );

    expect(response.status).toBe(404);
  });

  it("returns invalid city configuration as JSON", async () => {
    const response = await worker.fetch(
      new Request("https://example.test/api/cities"),
      makeEnv({ CITIES: "unknown" }),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Unknown city id in CITIES: unknown" });
  });

  it("substitutes the city's language in Wikidata queries", async () => {
    vi.stubGlobal("caches", {
      default: {
        match: async () => undefined,
        put: async () => undefined,
      },
    });
    const queries: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
        );
        queries.push(url.searchParams.get("query") ?? "");
        return new Response(JSON.stringify({ results: { bindings: [] } }));
      }),
    );

    const response = await worker.fetch(
      new Request("https://example.test/api/places?city=berlin"),
      makeEnv(),
    );

    expect(response.status).toBe(200);
    expect(queries).toHaveLength(2);
    expect(queries.every((query) => query.includes('"de,en"'))).toBe(true);
    expect(queries.every((query) => query.includes("https://de.wikipedia.org/"))).toBe(true);
  });

  it("only refreshes the enabled city's feeds", async () => {
    vi.stubGlobal("caches", {
      default: {
        match: async () => undefined,
        put: async () => undefined,
      },
    });
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
        );
        requestedUrls.push(url.href);
        if (url.hostname === "geo.api.gouv.fr") return new Response("[]");
        if (url.hostname === "query.wikidata.org") {
          return new Response(JSON.stringify({ results: { bindings: [] } }));
        }
        if (cities.tours.newsFeeds.some((feed) => new URL(feed.url).hostname === url.hostname)) {
          return new Response("<rss><channel></channel></rss>");
        }
        throw new Error(`Unexpected fetch: ${url.href}`);
      }),
    );

    const env = makeEnv({ CITIES: "tours" });
    const backgroundTasks: Promise<unknown>[] = [];
    worker.scheduled({} as ScheduledController, env, {
      waitUntil: (promise: Promise<unknown>) => backgroundTasks.push(promise),
    } as ExecutionContext);
    await Promise.all(backgroundTasks);

    const orleansFeed = cities.orleans.newsFeeds.find((feed) => feed.id === "ici")!;
    expect(requestedUrls).not.toContain(orleansFeed.url);
    expect(requestedUrls.some((url) => url.includes("/rss/orleans/"))).toBe(false);
  });
});
