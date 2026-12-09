# City Stories Map

City Stories Map is an interactive map of historical events, heritage, places, and contemporary local news. Deployments can enable any subset of the configured cities, currently Orléans, Tours, Blois, and Berlin.

## Run locally

Requires Node.js 22 and npm.

```sh
npm ci
npm run build
npm run dev
```

The local Cloudflare Worker serves the built frontend and the `/api/*` endpoints at <http://localhost:8787>. Rebuild with `npm run build` after changing frontend assets.

Useful project checks:

```sh
npm run typecheck
npm test
npm run build
```

For local scheduled-news testing, start Wrangler with its test scheduler and trigger the configured cron:

```sh
npx wrangler dev --test-scheduled --port 8787
curl "http://localhost:8787/__scheduled?cron=*/30+*+*+*+*"
```

## Self-hosting

Docker Compose runs the app, PostgreSQL-backed KV storage, and an optional multilingual spaCy location-extraction service:

```sh
cp .env.example .env
docker compose up -d --build
```

The app is available at <http://localhost:8080>. PostgreSQL data persists in the `postgres_data` named volume. The example password is for local development only; change it before exposing the database outside the Compose network.

Compose sets `NLP_URL=http://nlp:8000` to enable article-derived place extraction. The app fetches article HTML only for new RSS items, temporarily extracts paragraphs for NLP, and stores only the returned location entity strings—not article text. With `NLP_URL` unset, news location extraction uses RSS text and configured gazetteers only. Choose the cities that run in Compose with `CITIES` and `DEFAULT_CITY` as described below.

Available environment variables:

- `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`: PostgreSQL connection settings; Compose sets these for the app, with `PGPASSWORD` sourced from `POSTGRES_PASSWORD`.
- `POSTGRES_PASSWORD`: Compose database password, default `local-dev-only`; change it before exposing the database beyond the Compose network.
- `PORT`: app port, default `8080`.
- `CITIES`: comma-separated enabled city IDs; blank enables all configured cities.
- `DEFAULT_CITY`: default city ID; blank uses Orléans when enabled, otherwise the first enabled city.
- `SPACY_MODELS`: comma-separated spaCy models installed in the NLP image, default `fr_core_news_lg`.
- `NLP_URL`: NLP service base URL; unset disables article fetching and entity extraction.
- `NOMINATIM_URL`: geocoder base URL, default `https://nominatim.openstreetmap.org`; used for non-French street geocoding and NLP place lookup.
- `NOMINATIM_MIN_INTERVAL_MS`: minimum spacing between uncached Nominatim requests, default `15000`.
- `NOMINATIM_MAX_LOOKUPS`: maximum uncached Nominatim requests per refresh, default `10`.
- `NEWS_RETENTION_DAYS`: stored-news retention, default `60`.
- `NEWS_MAX_ITEMS`: maximum stored items, default `500`.

The public Nominatim usage policy restricts scripts run at regular intervals to four requests per minute. Requests are serialized with a 15-second default interval and capped at 10 uncached lookups per refresh. A self-hosted Nominatim instance can use a lower interval by setting `NOMINATIM_MIN_INTERVAL_MS`.

Each `lg` spaCy model uses about 1 GB of RAM. For French and German deployments, set `SPACY_MODELS=fr_core_news_lg,de_core_news_lg`.

### News archive (self-hosted)

Both the NLP and PostGIS images work on ARM64. On ARM64 hosts, set `POSTGIS_IMAGE=imresamu/postgis:16-3.5-alpine` to select the compatible PostGIS image.

Compose uses PostGIS to retain refreshed news indefinitely. `NEWS_RETENTION_DAYS` and `NEWS_MAX_ITEMS` limit only the rolling KV collection, not the archive. Query the archive with `from` and `to` dates or ISO timestamps (`to` is inclusive), `bbox` in west,south,east,north order, and `limit` (default 500, maximum 2000). For example:

```sh
curl "http://localhost:8080/api/news?city=orleans&from=2025-01-01&to=2025-06-30&bbox=1.89,47.89,1.93,47.91&limit=100"
```

## Deploy

The project targets Cloudflare Workers, with static assets and the API served by the same Worker.

```sh
npm run deploy
```

Authenticate Wrangler with Cloudflare before deploying. The Worker configuration is in `wrangler.jsonc`; deployment requires no separate frontend host.

The `NEWS` KV namespace stores refreshed RSS excerpts, commune gazetteers, and cached geocoding results. Create a namespace for a new Cloudflare account with `npx wrangler kv namespace create NEWS`, then place the returned ID in the `NEWS` binding in `wrangler.jsonc`. A scheduled Worker trigger refreshes enabled feeds every 30 minutes; `/api/news` also refreshes inline if its city has no stored news yet. Commune and geocoding caches expire after 30 days.

## Data sources and licenses

- **Wikidata**: place metadata, coordinates, and historical-event records, available under [CC0](https://www.wikidata.org/wiki/Wikidata:Copyright).
- **Curated city histories**: dated local events maintained in `worker/data/*-history.json`.
- **Wikipedia**: article summaries and descriptions, licensed under [CC BY-SA](https://en.wikipedia.org/wiki/Wikipedia:Copyrights).
- **Local news**: headlines and short excerpts from the RSS publishers configured for each city, linked to each publisher's article. RSS titles, excerpts of up to 280 characters, publication dates, locations, and links are stored. When optional NLP enrichment is enabled, article HTML is used transiently for place extraction; only the resulting entity strings are stored, never the article text.
- **Geocoding**: French street lookup uses the Base Adresse Nationale (BAN), and French commune data comes from [geo.api.gouv.fr](https://geo.api.gouv.fr/); other configured gazetteers use Wikidata and street lookup uses Nominatim.
- **OpenFreeMap / OpenStreetMap**: basemap tiles and geographic data, under the [ODbL](https://www.openstreetmap.org/copyright). Attribution is displayed on the map.
- **City Stories Map**: MIT License; see [`LICENSE`](./LICENSE).

Wikidata and Wikipedia results are fetched on demand and cached at the Worker for 24 hours. News is refreshed every 30 minutes and the API response is cached for 10 minutes.

## Adding a city

Add a city entry in `src/shared/cities.ts` with its ID and name, Wikidata ID, center, zoom, search radius, language (`lang`), lowercase ISO 3166-1 alpha-2 country code (`countryCode`), gazetteer, news radius, landmarks, stopwords, and RSS feeds. The supported gazetteers are `{ source: "fr-geo-api", departmentCode: "…" }` for French communes and `{ source: "wikidata" }` for Wikidata commune data.

Use `CITIES` to select enabled IDs in a deployment; for example, `CITIES=berlin` and `DEFAULT_CITY=berlin` deploy only Berlin. If `CITIES` is blank, all cities are enabled. `DEFAULT_CITY` must be among the enabled cities; if unset, the static default is used when enabled, otherwise the first enabled city in configuration order is selected. Wrangler has no city variables configured by default, so its demo serves all configured cities.

Set `SPACY_MODELS` to include the model for each enabled language when article NLP is enabled (for example, `fr_core_news_lg,de_core_news_lg`). Location-entity and street-name rules currently exist for French and German; adding another language requires adding its rules in `worker/languages.ts`. Curated history is optional: when needed, add `worker/data/<city-id>-history.json` and register it in `worker/index.ts`. The API accepts only configured city IDs; clients cannot supply arbitrary coordinates.

## 中文

City Stories Map 是一款探索城市历史、文化遗产、地点与本地新闻的互动地图，可通过部署配置选择城市。地图和 API 由同一个 Cloudflare Worker 提供。

本地运行需要 Node.js 22：执行 `npm ci`、`npm run build`，然后运行 `npm run dev`。新闻通过 RSS 标题和短摘录展示，并链接到原文；启用可选 NLP 时，文章文本仅临时用于地点抽取，不会保存。部署前请先登录 Cloudflare，再运行 `npm run deploy`。

数据来源包括 Wikidata、Wikipedia、各城市配置的 RSS 新闻源、法国的 BAN / geo.api.gouv.fr，以及其他国家使用的 Wikidata / Nominatim 地理数据；底图来自 OpenFreeMap / OpenStreetMap（ODbL）。
