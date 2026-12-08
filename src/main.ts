import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point } from "geojson";
import { cities, defaultCity } from "./shared/cities";
import type { PlacesCollection, PlaceProperties, StoryCategory } from "../worker/features";
import "./style.css";

const city = cities[defaultCity];
const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/liberty",
  center: [city.center.lon, city.center.lat],
  zoom: city.zoom,
});

map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

const status = document.querySelector<HTMLParagraphElement>("#map-status")!;
const storyPanel = document.querySelector<HTMLElement>("#story-panel")!;
const titleElement = document.querySelector<HTMLHeadingElement>("#story-title")!;
const categoryElement = document.querySelector<HTMLParagraphElement>("#story-category")!;
const yearElement = document.querySelector<HTMLParagraphElement>("#story-year")!;
const descriptionElement = document.querySelector<HTMLParagraphElement>("#story-description")!;
const summaryElement = document.querySelector<HTMLParagraphElement>("#story-summary")!;
const imageElement = document.querySelector<HTMLImageElement>("#story-image")!;
const wikipediaLink = document.querySelector<HTMLAnchorElement>("#wikipedia-link")!;
const wikidataLink = document.querySelector<HTMLAnchorElement>("#wikidata-link")!;
const closeButton = document.querySelector<HTMLButtonElement>("#close-story")!;
const checkboxes = [...document.querySelectorAll<HTMLInputElement>('input[name="category"]')];

let collection: PlacesCollection | undefined;
let activeStoryId: string | undefined;

function categoryName(category: StoryCategory): string {
  return category === "event" ? "Event" : category === "heritage" ? "Heritage" : "Place";
}

function selectedCategories(): StoryCategory[] {
  return checkboxes
    .filter((checkbox) => checkbox.checked)
    .map((checkbox) => checkbox.value as StoryCategory);
}

function updateVisibleStories(): void {
  if (!collection) return;
  const enabled = new Set(selectedCategories());
  const source = map.getSource("places") as maplibregl.GeoJSONSource | undefined;
  source?.setData({
    ...collection,
    features: collection.features.filter((feature) => enabled.has(feature.properties.category)),
  } as FeatureCollection);
}

function setLink(link: HTMLAnchorElement, href: string | undefined): void {
  if (href) {
    link.href = href;
    link.hidden = false;
  } else {
    link.removeAttribute("href");
    link.hidden = true;
  }
}

function showStory(properties: PlaceProperties): void {
  activeStoryId = properties.id;
  storyPanel.classList.add("is-open");
  storyPanel.setAttribute("aria-hidden", "false");
  titleElement.textContent = properties.title;
  categoryElement.textContent = categoryName(properties.category);
  categoryElement.dataset.category = properties.category;
  yearElement.textContent =
    properties.year === undefined
      ? ""
      : properties.year < 0
        ? `${Math.abs(properties.year)} BCE`
        : String(properties.year);
  yearElement.hidden = properties.year === undefined;
  descriptionElement.textContent = properties.description ?? "";
  imageElement.hidden = !properties.image;
  imageElement.onload = null;
  imageElement.onerror = () => {
    imageElement.hidden = true;
  };
  if (properties.image) {
    imageElement.src = properties.image;
    imageElement.alt = properties.title;
  } else {
    imageElement.removeAttribute("src");
  }
  summaryElement.textContent = properties.description ?? "";
  setLink(wikipediaLink, properties.wikipediaUrl);
  setLink(wikidataLink, properties.wikidataUrl);

  if (!properties.wikipediaTitle) return;
  summaryElement.textContent = "Loading Wikipedia summary…";
  const params = new URLSearchParams({ title: properties.wikipediaTitle, city: city.id });
  void fetch(`/api/summary?${params}`)
    .then(async (response) => {
      if (!response.ok) throw new Error("Summary unavailable");
      return (await response.json()) as {
        extract?: string;
        thumbnail?: string;
        url?: string;
      };
    })
    .then((summary) => {
      if (activeStoryId !== properties.id) return;
      summaryElement.textContent = summary.extract || properties.description || "";
      if (!properties.image && summary.thumbnail) {
        imageElement.src = summary.thumbnail;
        imageElement.alt = properties.title;
        imageElement.hidden = false;
      }
      if (summary.url) setLink(wikipediaLink, summary.url);
    })
    .catch(() => {
      if (activeStoryId === properties.id) {
        summaryElement.textContent = properties.description ?? "";
      }
    });
}

function closeStory(): void {
  activeStoryId = undefined;
  storyPanel.classList.remove("is-open");
  storyPanel.setAttribute("aria-hidden", "true");
}

closeButton.addEventListener("click", closeStory);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeStory();
});

for (const checkbox of checkboxes) {
  checkbox.addEventListener("change", updateVisibleStories);
}

map.on("load", async () => {
  try {
    const response = await fetch(`/api/places?city=${encodeURIComponent(city.id)}`);
    if (!response.ok) {
      const result = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(result?.error ?? `Request failed (${response.status})`);
    }
    collection = (await response.json()) as PlacesCollection;

    const counts: Record<StoryCategory, number> = { event: 0, heritage: 0, place: 0 };
    for (const feature of collection.features) counts[feature.properties.category] += 1;
    for (const [category, count] of Object.entries(counts)) {
      const element = document.querySelector<HTMLElement>(`[data-count="${category}"]`);
      if (element) element.textContent = String(count);
    }
    status.textContent = `${collection.features.length} stories nearby`;
    map.addSource("places", {
      type: "geojson",
      data: collection as FeatureCollection,
      cluster: true,
      clusterRadius: 48,
      clusterMaxZoom: 15,
    });
    map.addLayer({
      id: "clusters",
      type: "circle",
      source: "places",
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "#233d36",
        "circle-radius": ["step", ["get", "point_count"], 18, 25, 23, 100, 29],
        "circle-stroke-color": "#fffdf8",
        "circle-stroke-width": 2,
      },
    });
    map.addLayer({
      id: "cluster-count",
      type: "symbol",
      source: "places",
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-font": ["Open Sans Semibold"],
        "text-size": 12,
      },
      paint: { "text-color": "#ffffff" },
    });
    map.addLayer({
      id: "places",
      type: "circle",
      source: "places",
      filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-color": [
          "match",
          ["get", "category"],
          "event",
          "#c85146",
          "heritage",
          "#c48a32",
          "#4c83a1",
        ],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 7],
        "circle-stroke-color": "#fffdf8",
        "circle-stroke-width": 1.5,
      },
    });

    map.on("click", "clusters", (event) => {
      const feature = map.queryRenderedFeatures(event.point, { layers: ["clusters"] })[0];
      if (!feature) return;
      const clusterId = feature.properties?.cluster_id as number;
      const source = map.getSource("places") as maplibregl.GeoJSONSource;
      void source.getClusterExpansionZoom(clusterId).then((zoom) => {
        const coordinates = (feature.geometry as Point).coordinates as [number, number];
        map.easeTo({ center: coordinates, zoom });
      });
    });
    map.on("click", "places", (event) => {
      const feature = event.features?.[0];
      if (feature?.properties) showStory(feature.properties as PlaceProperties);
    });
    for (const layer of ["clusters", "places"]) {
      map.on("mouseenter", layer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layer, () => {
        map.getCanvas().style.cursor = "";
      });
    }
  } catch (error) {
    status.textContent =
      error instanceof Error ? `Stories could not be loaded: ${error.message}` : "Stories could not be loaded.";
    status.classList.add("is-error");
  }
});
