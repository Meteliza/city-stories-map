import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point } from "geojson";
import { cities, defaultCity } from "./shared/cities";
import { capitalizeFirstCharacter } from "./shared/text";
import type { PlacesCollection, PlaceProperties, StoryCategory } from "../worker/features";
import "./style.css";

const city = cities[defaultCity];
const clusterMaxZoom = 16;
const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/liberty",
  center: [city.center.lon, city.center.lat],
  zoom: city.zoom,
});

map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

const status = document.querySelector<HTMLParagraphElement>("#map-status")!;
const storyPanel = document.querySelector<HTMLElement>("#story-panel")!;
const storyList = document.querySelector<HTMLElement>("#story-list")!;
const storyListTitle = document.querySelector<HTMLHeadingElement>("#story-list-title")!;
const storyListItems = document.querySelector<HTMLDivElement>("#story-list-items")!;
const storyDetail = document.querySelector<HTMLElement>("#story-detail")!;
const titleElement = document.querySelector<HTMLHeadingElement>("#story-title")!;
const categoryElement = document.querySelector<HTMLParagraphElement>("#story-category")!;
const yearElement = document.querySelector<HTMLParagraphElement>("#story-year")!;
const descriptionElement = document.querySelector<HTMLParagraphElement>("#story-description")!;
const summaryElement = document.querySelector<HTMLParagraphElement>("#story-summary")!;
const imageElement = document.querySelector<HTMLImageElement>("#story-image")!;
const wikipediaLink = document.querySelector<HTMLAnchorElement>("#wikipedia-link")!;
const wikidataLink = document.querySelector<HTMLAnchorElement>("#wikidata-link")!;
const closeButton = document.querySelector<HTMLButtonElement>("#close-story")!;
const backToListButton = document.querySelector<HTMLButtonElement>("#back-to-list")!;
const checkboxes = [...document.querySelectorAll<HTMLInputElement>('input[name="category"]')];

let collection: PlacesCollection | undefined;
let activeStoryId: string | undefined;
let listStories: PlaceProperties[] | undefined;

function categoryName(category: StoryCategory): string {
  return category === "event" ? "Event" : category === "heritage" ? "Heritage" : "Place";
}

function formatYear(year: number): string {
  return year < 0 ? `${Math.abs(year)} BCE` : String(year);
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

function showStory(properties: PlaceProperties, fromList = false): void {
  if (!fromList) listStories = undefined;
  activeStoryId = properties.id;
  storyList.hidden = true;
  storyDetail.hidden = false;
  backToListButton.hidden = !fromList;
  storyPanel.classList.add("is-open");
  storyPanel.setAttribute("aria-hidden", "false");
  titleElement.textContent = capitalizeFirstCharacter(properties.title);
  categoryElement.textContent = categoryName(properties.category);
  categoryElement.dataset.category = properties.category;
  yearElement.textContent = properties.year === undefined ? "" : formatYear(properties.year);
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
  summaryElement.textContent = "";
  summaryElement.hidden = true;
  summaryElement.classList.remove("is-loading");
  setLink(wikipediaLink, properties.wikipediaUrl);
  setLink(wikidataLink, properties.wikidataUrl);

  if (!properties.wikipediaTitle) return;
  summaryElement.textContent = "Loading Wikipedia summary…";
  summaryElement.classList.add("is-loading");
  summaryElement.hidden = false;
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
      summaryElement.classList.remove("is-loading");
      const extract = summary.extract?.trim() ?? "";
      const description = properties.description?.trim() ?? "";
      summaryElement.textContent = extract && extract !== description ? extract : "";
      summaryElement.hidden = !summaryElement.textContent;
      if (!properties.image && summary.thumbnail) {
        imageElement.src = summary.thumbnail;
        imageElement.alt = properties.title;
        imageElement.hidden = false;
      }
      if (summary.url) setLink(wikipediaLink, summary.url);
    })
    .catch(() => {
      if (activeStoryId === properties.id) {
        summaryElement.classList.remove("is-loading");
        summaryElement.textContent = "";
        summaryElement.hidden = true;
      }
    });
}

function showStoryList(stories: PlaceProperties[]): void {
  if (stories.length === 0) return;
  activeStoryId = undefined;
  listStories = stories;
  storyDetail.hidden = true;
  storyList.hidden = false;
  backToListButton.hidden = true;
  storyListTitle.textContent = `${stories.length} stories here`;
  storyListItems.replaceChildren();
  for (const properties of stories) {
    const button = document.createElement("button");
    button.className = "story-list-item";
    button.type = "button";

    const dot = document.createElement("span");
    dot.className = "story-list-dot";
    dot.dataset.category = properties.category;
    dot.setAttribute("aria-hidden", "true");

    const title = document.createElement("span");
    title.className = "story-list-title";
    title.textContent = capitalizeFirstCharacter(properties.title);
    button.append(dot, title);

    if (properties.year !== undefined) {
      const year = document.createElement("span");
      year.className = "story-list-year";
      year.textContent = formatYear(properties.year);
      button.append(year);
    }

    button.addEventListener("click", () => showStory(properties, true));
    storyListItems.append(button);
  }
  storyPanel.classList.add("is-open");
  storyPanel.setAttribute("aria-hidden", "false");
}

function closeStory(): void {
  activeStoryId = undefined;
  listStories = undefined;
  storyPanel.classList.remove("is-open");
  storyPanel.setAttribute("aria-hidden", "true");
}

closeButton.addEventListener("click", closeStory);
backToListButton.addEventListener("click", () => {
  if (listStories) showStoryList(listStories);
});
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
      clusterRadius: 40,
      clusterMaxZoom,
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
      const currentZoom = map.getZoom();
      void source.getClusterExpansionZoom(clusterId).then(async (zoom) => {
        const coordinates = (feature.geometry as Point).coordinates as [number, number];
        if (zoom > clusterMaxZoom || currentZoom >= clusterMaxZoom) {
          const leaves = await source.getClusterLeaves(clusterId, 100, 0);
          const stories = leaves.flatMap((leaf) =>
            leaf.properties ? [leaf.properties as PlaceProperties] : [],
          );
          showStoryList(stories);
        } else {
          map.easeTo({ center: coordinates, zoom });
        }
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
