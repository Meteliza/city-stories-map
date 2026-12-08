# City Stories Map

City Stories Map is an interactive map of historical events, heritage, places, and contemporary news around a city. Orléans, France is the first city, with more cities designed to be added through the shared city configuration.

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

## Deploy

The project targets Cloudflare Workers, with static assets and the API served by the same Worker.

```sh
npm run deploy
```

Authenticate Wrangler with Cloudflare before deploying. The Worker configuration is in `wrangler.jsonc`; deployment requires no separate frontend host.

The `NEWS` KV namespace stores refreshed RSS excerpts, commune gazetteers, and cached BAN geocoding results. Create a namespace for a new Cloudflare account with `npx wrangler kv namespace create NEWS`, then place the returned ID in the `NEWS` binding in `wrangler.jsonc`. A scheduled Worker trigger refreshes configured feeds every 30 minutes; `/api/news` also refreshes inline if its city has no stored news yet. Commune and geocoding caches expire after 30 days.

## Data sources and licenses

- **Wikidata**: place metadata, coordinates, and historical-event records, available under [CC0](https://www.wikidata.org/wiki/Wikidata:Copyright).
- **Curated Orléans history**: a set of dated local events maintained in `worker/data/orleans-history.json`.
- **Wikipedia**: article summaries and descriptions, licensed under [CC BY-SA](https://en.wikipedia.org/wiki/Wikipedia:Copyrights).
- **Local news**: headlines and short excerpts from France 3 Centre-Val de Loire, ici Orléans, and Magcentre, linked to each publisher's article. Only RSS titles, excerpts of up to 280 characters, publication dates, locations, and links are stored; full article text is never fetched or stored.
- **Geocoding**: street lookup uses the Base Adresse Nationale (BAN); commune data comes from [geo.api.gouv.fr](https://geo.api.gouv.fr/), both under Etalab's open-data terms.
- **OpenFreeMap / OpenStreetMap**: basemap tiles and geographic data, under the [ODbL](https://www.openstreetmap.org/copyright). Attribution is displayed on the map.
- **City Stories Map**: MIT License; see [`LICENSE`](./LICENSE).

Wikidata and Wikipedia results are fetched on demand and cached at the Worker for 24 hours. News is refreshed every 30 minutes and the API response is cached for 10 minutes.

## Adding a city

Add a city entry in `src/shared/cities.ts` with its Wikidata ID, center, zoom, search radius, Wikipedia language, department code, news radius, and RSS feeds. The API accepts only configured city IDs; clients cannot supply arbitrary coordinates.

## 中文

City Stories Map 是一款探索城市历史、文化遗产、地点与本地新闻的互动地图，首个城市为法国奥尔良。地图和 API 由同一个 Cloudflare Worker 提供。

本地运行需要 Node.js 22：执行 `npm ci`、`npm run build`，然后运行 `npm run dev`。新闻通过 RSS 标题和短摘录展示，并链接到原文；不会抓取或保存完整文章。部署前请先登录 Cloudflare，再运行 `npm run deploy`。

数据来源：Wikidata（CC0）、Wikipedia（CC BY-SA）、France 3 Centre-Val de Loire、ici Orléans、Magcentre，以及 BAN / geo.api.gouv.fr（Etalab）；底图来自 OpenFreeMap / OpenStreetMap（ODbL）。
