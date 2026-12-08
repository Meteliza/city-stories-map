import type { Sql } from "postgres";
import {
  normalizeInclusiveTo,
  type NewsArchive,
  type NewsQuery,
} from "../worker/newsArchive";
import type { NewsFeature, LocationPrecision } from "../worker/news";

interface NewsArchiveRow {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  published: string | Date;
  location_name: string;
  precision: LocationPrecision;
  lon: number;
  lat: number;
}

export async function createNewsArchive(sql: Sql): Promise<NewsArchive> {
  await sql`CREATE EXTENSION IF NOT EXISTS postgis`;
  await sql`
    CREATE TABLE IF NOT EXISTS news_archive (
      city text NOT NULL,
      id text NOT NULL,
      title text NOT NULL,
      summary text NOT NULL,
      url text NOT NULL,
      source text NOT NULL,
      published timestamptz NOT NULL,
      location_name text NOT NULL,
      precision text NOT NULL,
      geom geometry(Point, 4326) NOT NULL,
      first_seen timestamptz NOT NULL DEFAULT now(),
      last_seen timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (city, id)
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS news_archive_geom_idx ON news_archive USING gist (geom)`;
  await sql`
    CREATE INDEX IF NOT EXISTS news_archive_city_published_idx
    ON news_archive (city, published DESC)
  `;

  return {
    async upsert(cityId: string, features: NewsFeature[]): Promise<void> {
      if (features.length === 0) return;
      const rows = features.map((feature) => {
        const properties = feature.properties;
        const [longitude, latitude] = feature.geometry.coordinates;
        return sql`(
          ${cityId},
          ${properties.id},
          ${properties.title},
          ${properties.summary},
          ${properties.url},
          ${properties.source},
          ${properties.published},
          ${properties.locationName},
          ${properties.precision},
          ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)
        )`;
      });
      await sql`
        INSERT INTO news_archive (
          city, id, title, summary, url, source, published, location_name, precision, geom
        )
        VALUES ${sql`,`.join(rows)}
        ON CONFLICT (city, id) DO UPDATE SET
          title = EXCLUDED.title,
          summary = EXCLUDED.summary,
          url = EXCLUDED.url,
          source = EXCLUDED.source,
          published = EXCLUDED.published,
          location_name = EXCLUDED.location_name,
          precision = EXCLUDED.precision,
          geom = EXCLUDED.geom,
          last_seen = now()
      `;
    },

    async remove(cityId: string, ids: string[]): Promise<void> {
      if (ids.length === 0) return;
      await sql`
        DELETE FROM news_archive
        WHERE city = ${cityId} AND id = ANY(${ids})
      `;
    },

    async query(cityId: string, query: NewsQuery): Promise<NewsFeature[]> {
      const conditions = [sql`city = ${cityId}`];
      if (query.from !== undefined) {
        conditions.push(sql`published >= ${query.from}::timestamptz`);
      }
      if (query.to !== undefined) {
        conditions.push(sql`published <= ${normalizeInclusiveTo(query.to)}::timestamptz`);
      }
      if (query.bbox) {
        const [west, south, east, north] = query.bbox;
        conditions.push(sql`geom && ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)`);
      }
      const where = sql`AND`.join(conditions);
      const rows = await sql`
        SELECT
          id, title, summary, url, source, published, location_name, precision,
        ST_X(geom) AS lon, ST_Y(geom) AS lat
        FROM news_archive
        WHERE ${where}
        ORDER BY published DESC
        LIMIT ${query.limit}
      `;
      return (rows as unknown as NewsArchiveRow[]).map((row) => {
        const published =
          row.published instanceof Date ? row.published.toISOString() : new Date(row.published).toISOString();
        return {
          type: "Feature",
          id: row.id,
          geometry: { type: "Point", coordinates: [row.lon, row.lat] },
          properties: {
            id: row.id,
            category: "news",
            title: row.title,
            summary: row.summary,
            url: row.url,
            source: row.source,
            published,
            locationName: row.location_name,
            precision: row.precision,
          },
        };
      });
    },
  };
}
