import { serve } from "@hono/node-server";
import postgres from "postgres";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { enabledCities, resolveDefaultCity } from "../src/shared/cities";
import worker, { type Env } from "../worker/index";
import { createNewsArchive } from "./newsArchive";

const enabled = enabledCities(process.env.CITIES);
resolveDefaultCity(enabled, process.env.DEFAULT_CITY);

const databaseUrl = process.env.DATABASE_URL;
const sql = databaseUrl ? postgres(databaseUrl) : postgres();
await sql`
  CREATE TABLE IF NOT EXISTS kv (
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    expires_at timestamptz
  )
`;
const newsArchive = await createNewsArchive(sql);

const kv = {
  async get<T>(key: string, _type?: "json"): Promise<T | null> {
    const rows = await sql`
      SELECT value FROM kv
      WHERE key = ${key} AND (expires_at IS NULL OR expires_at > now())
    `;
    return (rows[0]?.value as T | undefined) ?? null;
  },
  async put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void> {
    const expiresAt =
      options?.expirationTtl === undefined
        ? null
        : new Date(Date.now() + options.expirationTtl * 1000);
    await sql`
      INSERT INTO kv (key, value, expires_at)
      VALUES (${key}, ${sql.json(JSON.parse(value))}, ${expiresAt})
      ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at
    `;
  },
};

const cacheEntries = new Map<string, { response: Response; expiresAt: number }>();

function cacheKey(request: Request | string | URL): string {
  return request instanceof Request ? request.url : request.toString();
}

const memoryCache = {
  async match(request: Request | string | URL): Promise<Response | undefined> {
    const key = cacheKey(request);
    const entry = cacheEntries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      cacheEntries.delete(key);
      return undefined;
    }
    return entry.response.clone();
  },
  async put(request: Request | string | URL, response: Response): Promise<void> {
    const now = Date.now();
    for (const [key, entry] of cacheEntries) {
      if (entry.expiresAt <= now) cacheEntries.delete(key);
    }

    const key = cacheKey(request);
    const directives = response.headers.get("Cache-Control") ?? "";
    const maxAge = directives.match(/(?:^|,)\s*max-age=(\d+)/iu)?.[1];
    const seconds = maxAge === undefined ? 0 : Number(maxAge);
    if (/\b(?:no-store|no-cache)\b/iu.test(directives) || !Number.isFinite(seconds) || seconds <= 0) {
      cacheEntries.delete(key);
      return;
    }
    if (!cacheEntries.has(key) && cacheEntries.size >= 500) {
      const oldestKey = cacheEntries.keys().next().value;
      if (oldestKey !== undefined) cacheEntries.delete(oldestKey);
    }
    cacheEntries.set(key, {
      response: response.clone(),
      expiresAt: now + seconds * 1000,
    });
  },
  async delete(request: Request | string | URL): Promise<boolean> {
    return cacheEntries.delete(cacheKey(request));
  },
};

Object.defineProperty(globalThis, "caches", {
  configurable: true,
  value: { default: memoryCache } as unknown as CacheStorage,
});

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const distDirectory = resolve(process.cwd(), "dist");

async function fetchAssets(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/u, "");
  const requestedPath = resolve(distDirectory, relativePath);
  if (requestedPath !== distDirectory && !requestedPath.startsWith(`${distDirectory}${sep}`)) {
    return new Response("Not found", { status: 404 });
  }

  let filePath = requestedPath;
  try {
    if (!(await stat(filePath)).isFile()) throw new Error("Not a file");
  } catch {
    filePath = resolve(distDirectory, "index.html");
  }

  const body = await readFile(filePath);
  const headers = {
    "Content-Type": contentTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream",
  };
  return new Response(request.method === "HEAD" ? null : body, { headers });
}

const env: Env = {
  ASSETS: { fetch: fetchAssets } as unknown as Fetcher,
  NEWS: kv as unknown as KVNamespace,
  NEWS_ARCHIVE: newsArchive,
  CITIES: process.env.CITIES,
  DEFAULT_CITY: process.env.DEFAULT_CITY,
  NLP_URL: process.env.NLP_URL,
  NOMINATIM_URL: process.env.NOMINATIM_URL,
  NOMINATIM_MIN_INTERVAL_MS: process.env.NOMINATIM_MIN_INTERVAL_MS,
  NOMINATIM_MAX_LOOKUPS: process.env.NOMINATIM_MAX_LOOKUPS,
  NEWS_RETENTION_DAYS: process.env.NEWS_RETENTION_DAYS,
  NEWS_MAX_ITEMS: process.env.NEWS_MAX_ITEMS,
};

const waitUntilTasks = new Set<Promise<void>>();
const context = {
  waitUntil(promise: Promise<unknown>): void {
    const tracked = Promise.resolve(promise)
      .then(() => console.log("Worker background task completed"))
      .catch((error: unknown) => console.error("Worker background task failed", error));
    waitUntilTasks.add(tracked);
    void tracked.finally(() => waitUntilTasks.delete(tracked));
  },
  passThroughOnException(): void {},
} as unknown as ExecutionContext;

const workerFetch = worker.fetch as unknown as (
  request: Request,
  env: Env,
  ctx: ExecutionContext,
) => Promise<Response>;
const port = Number(process.env.PORT ?? "8080");
const server = serve({
  fetch: (request) => workerFetch(request, env, context),
  port,
  hostname: "0.0.0.0",
});

console.log(`City Stories Map listening on port ${port}`);

function runScheduledRefresh(): void {
  try {
    worker.scheduled(
      {
        scheduledTime: Date.now(),
        cron: "*/30 * * * *",
        noRetry(): void {},
      } as ScheduledController,
      env,
      context,
    );
  } catch (error) {
    console.error("Scheduled refresh failed to start", error);
  }
}

runScheduledRefresh();
const scheduleTimer = setInterval(runScheduledRefresh, 30 * 60 * 1000);
scheduleTimer.unref();

process.on("SIGTERM", () => {
  clearInterval(scheduleTimer);
  server.close(() => {
    void sql.end().finally(() => process.exit(0));
  });
});
