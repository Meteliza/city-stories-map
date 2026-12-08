import { describe, expect, it } from "vitest";
import {
  filterNewsFeatures,
  hasArchiveFilter,
  parseNewsQuery,
  type NewsQuery,
} from "../worker/newsArchive";
import type { NewsFeature } from "../worker/news";

function feature(id: string, published: string, coordinates: [number, number]): NewsFeature {
  return {
    type: "Feature",
    id,
    geometry: { type: "Point", coordinates },
    properties: {
      id,
      category: "news",
      title: id,
      summary: "",
      url: `https://example.test/${id}`,
      source: "Example",
      published,
      locationName: "Orléans",
      precision: "commune",
    },
  };
}

describe("news archive query parsing", () => {
  it("parses a full query", () => {
    expect(
      parseNewsQuery(
        new URLSearchParams(
          "from=2025-01-01&to=2025-01-31T23%3A59%3A59Z&bbox=1.8%2C47.8%2C2%2C48&limit=75",
        ),
      ),
    ).toEqual({
      from: "2025-01-01",
      to: "2025-01-31T23:59:59Z",
      bbox: [1.8, 47.8, 2, 48],
      limit: 75,
    });
  });

  it("rejects malformed, reversed, and out-of-range bounding boxes", () => {
    expect(parseNewsQuery(new URLSearchParams("bbox=1,2,3"))).toMatchObject({ error: expect.any(String) });
    expect(parseNewsQuery(new URLSearchParams("bbox=2,1,1,3"))).toMatchObject({ error: expect.any(String) });
    expect(parseNewsQuery(new URLSearchParams("bbox=1,2,3,95"))).toMatchObject({ error: expect.any(String) });
  });

  it("rejects invalid dates and non-integer limits", () => {
    expect(parseNewsQuery(new URLSearchParams("from=not-a-date"))).toMatchObject({ error: expect.any(String) });
    expect(parseNewsQuery(new URLSearchParams("limit=abc"))).toMatchObject({ error: expect.any(String) });
    expect(parseNewsQuery(new URLSearchParams("limit=1.5"))).toMatchObject({ error: expect.any(String) });
  });

  it("clamps the maximum limit and defaults to 500", () => {
    expect(parseNewsQuery(new URLSearchParams("limit=5000"))).toMatchObject({ limit: 2000 });
    expect(
      parseNewsQuery(new URLSearchParams("limit=999999999999999999999")),
    ).toMatchObject({ limit: 2000 });
    expect(parseNewsQuery(new URLSearchParams())).toMatchObject({ limit: 500 });
  });
});

describe("news archive filtering", () => {
  const features = [
    feature("from", "2025-01-01T00:00:00.000Z", [1, 47]),
    feature("middle", "2025-01-02T12:00:00.000Z", [1.5, 47.5]),
    feature("to", "2025-01-03T12:00:00.000Z", [2, 48]),
    feature("outside-bbox", "2025-01-03T13:00:00.000Z", [2.1, 47.5]),
    feature("outside-date", "2025-01-04T00:00:00.000Z", [1.5, 47.5]),
  ];
  const query: NewsQuery = {
    from: "2025-01-01",
    to: "2025-01-03",
    bbox: [1, 47, 2, 48],
    limit: 10,
  };

  it("includes date and bbox boundaries and excludes out-of-range features", () => {
    expect(filterNewsFeatures(features, query).map((item) => item.id)).toEqual([
      "to",
      "middle",
      "from",
    ]);
  });

  it("sorts newest first and applies the limit", () => {
    expect(filterNewsFeatures(features, { ...query, limit: 2 }).map((item) => item.id)).toEqual([
      "to",
      "middle",
    ]);
  });

  it("detects whether an archive filter is present", () => {
    expect(hasArchiveFilter({ limit: 500 })).toBe(false);
    expect(hasArchiveFilter({ from: "2025-01-01", limit: 500 })).toBe(true);
  });
});
