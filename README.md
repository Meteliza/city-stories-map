# City Stories Map

City Stories Map is an interactive map of the places, heritage, and events that shape a city's story. Orléans, France is the first city, with more cities designed to be added through the shared city configuration.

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

## Deploy

The project targets Cloudflare Workers, with static assets and the API served by the same Worker.

```sh
npm run deploy
```

Authenticate Wrangler with Cloudflare before deploying. The Worker configuration is in `wrangler.jsonc`; deployment requires no separate frontend host.

## Data sources and licenses

- **Wikidata**: place metadata and coordinates, available under [CC0](https://www.wikidata.org/wiki/Wikidata:Copyright).
- **Wikipedia**: article summaries and descriptions, licensed under [CC BY-SA](https://en.wikipedia.org/wiki/Wikipedia:Copyrights).
- **OpenFreeMap / OpenStreetMap**: basemap tiles and geographic data, under the [ODbL](https://www.openstreetmap.org/copyright). Attribution is displayed on the map.
- **City Stories Map**: MIT License; see [`LICENSE`](./LICENSE).

Wikidata and Wikipedia results are fetched on demand and cached at the Worker for 24 hours.

## Adding a city

Add a city entry in `src/shared/cities.ts` with its center, zoom, search radius, and Wikipedia language. The API accepts only configured city IDs; clients cannot supply arbitrary coordinates.

## 中文

City Stories Map 是一款探索城市历史、文化遗产与事件的互动地图，首个城市为法国奥尔良。地图和 API 由同一个 Cloudflare Worker 提供。

本地运行需要 Node.js 22：执行 `npm ci`、`npm run build`，然后运行 `npm run dev`。部署前请先登录 Cloudflare，再运行 `npm run deploy`。

数据来源：Wikidata（CC0）、Wikipedia（CC BY-SA）以及 OpenFreeMap / OpenStreetMap（ODbL）。
