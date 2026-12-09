import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point } from "geojson";
import type { CityBootstrap } from "./cityBootstrap";
import { capitalizeFirstCharacter } from "./shared/text";
import type { PlacesCollection, PlaceProperties, StoryCategory } from "../worker/features";
import type { NewsCollection, NewsFeature, NewsProperties } from "../worker/news";
import "./style.css";

const bootstrap: CityBootstrap | undefined = window.cityStoriesMapBootstrap;
if (!bootstrap) throw new Error("City configuration has not been loaded");
const { city, enabledCities } = bootstrap;
const clusterMaxZoom = 16;
const currentYear = new Date().getFullYear();
const citySelect = document.querySelector<HTMLSelectElement>("#city-select")!;
const citySelectLabel = document.querySelector<HTMLLabelElement>(".city-select-label")!;
for (const configuredCity of enabledCities) {
  const option = document.createElement("option");
  option.value = configuredCity.id;
  option.textContent = configuredCity.name;
  citySelect.append(option);
}
if (enabledCities.length === 1) {
  citySelect.hidden = true;
  citySelectLabel.hidden = true;
}
citySelect.value = city.id;
citySelect.addEventListener("change", () => {
  window.location.assign(`?city=${encodeURIComponent(citySelect.value)}`);
});
document.title = `${city.name} — Stories Around You`;
document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content =
  `Explore ${city.name} through its history, heritage, and today's local news.`;
document.querySelector<HTMLElement>("#city-name")!.textContent = city.name;
document.querySelector<HTMLParagraphElement>("#panel-intro")!.textContent =
  `Explore local history and the news shaping ${city.name} today.`;
document.querySelector<HTMLElement>("#map")!.setAttribute(
  "aria-label",
  `Interactive map of stories around ${city.name}`,
);
document.querySelector<HTMLElement>("#news-sources")!.textContent = city.newsFeeds
  .map((feed) => feed.name)
  .join(", ");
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
const newBadgeElement = document.querySelector<HTMLSpanElement>("#story-new-badge")!;
const yearElement = document.querySelector<HTMLParagraphElement>("#story-year")!;
const locationElement = document.querySelector<HTMLParagraphElement>("#story-location")!;
const descriptionElement = document.querySelector<HTMLParagraphElement>("#story-description")!;
const summaryElement = document.querySelector<HTMLParagraphElement>("#story-summary")!;
const imageElement = document.querySelector<HTMLImageElement>("#story-image")!;
const wikipediaLink = document.querySelector<HTMLAnchorElement>("#wikipedia-link")!;
const wikidataLink = document.querySelector<HTMLAnchorElement>("#wikidata-link")!;
const newsLink = document.querySelector<HTMLAnchorElement>("#news-link")!;
const closeButton = document.querySelector<HTMLButtonElement>("#close-story")!;
const backToListButton = document.querySelector<HTMLButtonElement>("#back-to-list")!;
const checkboxes = [...document.querySelectorAll<HTMLInputElement>('input[name="category"]')];
const newsPeriod = document.querySelector<HTMLSelectElement>("#news-period")!;
const yearStartInput = document.querySelector<HTMLInputElement>("#year-start")!;
const yearEndInput = document.querySelector<HTMLInputElement>("#year-end")!;
const yearRangeLabel = document.querySelector<HTMLSpanElement>("#year-range-label")!;
const timelineTrack = document.querySelector<HTMLDivElement>("#timeline-track")!;
const timelineEras = [...document.querySelectorAll<HTMLButtonElement>("[data-era]")];

let collection: PlacesCollection | undefined;
let newsCollection: NewsCollection | undefined;
let defaultNewsCollection: NewsCollection | undefined;
let newsMapFeatures: NewsMapFeature[] = [];
const archiveNewsCache = new Map<string, NewsCollection>();
const archiveNewsRequests = new Map<string, Promise<NewsCollection>>();
let activeStoryId: string | undefined;
let listStories: MapProperties[] | undefined;
let minimumYear = Math.floor(currentYear / 100) * 100;
let selectedStartYear = minimumYear;
let selectedEndYear = currentYear;

type NewsMapProperties = NewsProperties & { isNew: boolean };
type NewsMapFeature = Omit<NewsFeature, "properties"> & { properties: NewsMapProperties };
type MapProperties = PlaceProperties | NewsMapProperties;

function isNews(properties: MapProperties): properties is NewsMapProperties {
  return properties.category === "news";
}

function publishedWithinLastDay(published: string, now: number): boolean {
  const timestamp = Date.parse(published);
  return Number.isFinite(timestamp) && timestamp >= now - 86_400_000 && timestamp <= now;
}

function markNewsAsNew(features: NewsFeature[], now: number): NewsMapFeature[] {
  return features.map((feature) => ({
    ...feature,
    properties: {
      ...feature.properties,
      isNew: publishedWithinLastDay(feature.properties.published, now),
    },
  }));
}

async function loadArchiveNews(period: "365" | "all"): Promise<NewsCollection> {
  const cached = archiveNewsCache.get(period);
  if (cached) return cached;
  const pending = archiveNewsRequests.get(period);
  if (pending) return pending;

  const from =
    period === "all"
      ? "1970-01-01"
      : new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const params = new URLSearchParams({ city: city.id, from });
  const request = fetch(`/api/news?${params}`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`News request failed (${response.status})`);
      return (await response.json()) as NewsCollection;
    })
    .then((result) => {
      archiveNewsCache.set(period, result);
      return result;
    })
    .finally(() => archiveNewsRequests.delete(period));
  archiveNewsRequests.set(period, request);
  return request;
}

async function updateNewsPeriod(): Promise<void> {
  if (!defaultNewsCollection) return;
  const period = newsPeriod.value;
  let selectedCollection = defaultNewsCollection;
  if (period === "365" || period === "all") {
    try {
      selectedCollection = await loadArchiveNews(period);
    } catch {
      if (newsPeriod.value === period) {
        status.title = "News could not be loaded";
        status.classList.add("is-error");
      }
      return;
    }
  }
  if (newsPeriod.value !== period) return;

  newsCollection = selectedCollection;
  newsMapFeatures = markNewsAsNew(newsCollection.features, Date.now());
  if (newsCollection.updatedAt) {
    status.removeAttribute("title");
    status.classList.remove("is-error");
  }
  updateCountsAndStatus();
  updateVisibleStories();
}

function categoryName(category: StoryCategory): string {
  return category === "event" ? "Event" : category === "heritage" ? "Heritage" : "Place";
}

function formatYear(year: number): string {
  return year < 0 ? `${Math.abs(year)} BCE` : String(year);
}

function formatShortNewsDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(city.lang, { day: "numeric", month: "short" });
}

function formatNewsDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(city.lang, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

function hasFullYearRange(): boolean {
  return selectedStartYear <= minimumYear && selectedEndYear >= currentYear;
}

function updateRangeDisplay(): void {
  yearRangeLabel.textContent = `${formatYear(selectedStartYear)} – ${formatYear(selectedEndYear)}`;
  const span = currentYear - minimumYear;
  const left = span > 0 ? ((selectedStartYear - minimumYear) / span) * 100 : 0;
  const right = span > 0 ? ((selectedEndYear - minimumYear) / span) * 100 : 100;
  timelineTrack.style.left = `${left}%`;
  timelineTrack.style.width = `${Math.max(0, right - left)}%`;
}

function updateVisibleStories(): void {
  const enabled = new Set(checkboxes.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value));
  const fullRange = hasFullYearRange();
  const storyFeatures =
    collection?.features.filter((feature) => {
      if (!enabled.has(feature.properties.category)) return false;
      const year = feature.properties.year;
      if (year === undefined) return fullRange;
      return year >= selectedStartYear && year <= selectedEndYear;
    }) ?? [];
  const storySource = map.getSource("places") as maplibregl.GeoJSONSource | undefined;
  storySource?.setData({ type: "FeatureCollection", features: storyFeatures } as FeatureCollection);

  const periodDays = newsPeriod.value;
  const cutoff =
    periodDays === "all" ? Number.NEGATIVE_INFINITY : Date.now() - Number(periodDays) * 86_400_000;
  const newsFeatures =
    newsMapFeatures.filter(
      (feature) =>
        enabled.has("news") && (periodDays === "all" || Date.parse(feature.properties.published) >= cutoff),
    ) ?? [];
  const newsSource = map.getSource("news") as maplibregl.GeoJSONSource | undefined;
  newsSource?.setData({ type: "FeatureCollection", features: newsFeatures } as FeatureCollection);
}

function initializeTimeline(features: PlaceProperties[]): void {
  const datedYears = features
    .map((feature) => feature.year)
    .filter((year): year is number => year !== undefined);
  minimumYear = datedYears.length
    ? Math.floor(Math.min(...datedYears) / 100) * 100
    : Math.floor(currentYear / 100) * 100;
  selectedStartYear = minimumYear;
  selectedEndYear = currentYear;
  yearStartInput.min = String(minimumYear);
  yearStartInput.max = String(currentYear);
  yearEndInput.min = String(minimumYear);
  yearEndInput.max = String(currentYear);
  yearStartInput.value = String(selectedStartYear);
  yearEndInput.value = String(selectedEndYear);
  updateRangeDisplay();
}

function updateRangeFromInputs(changedInput: HTMLInputElement): void {
  selectedStartYear = Number(yearStartInput.value);
  selectedEndYear = Number(yearEndInput.value);
  if (selectedStartYear > selectedEndYear) {
    if (changedInput === yearStartInput) {
      selectedStartYear = selectedEndYear;
      yearStartInput.value = String(selectedStartYear);
    } else {
      selectedEndYear = selectedStartYear;
      yearEndInput.value = String(selectedEndYear);
    }
  }
  updateRangeHandleStacking();
  timelineEras.forEach((button) => button.classList.remove("is-active"));
  updateRangeDisplay();
  updateVisibleStories();
}

function applyEra(era: string): void {
  const eraRanges: Record<string, [number, number]> = {
    all: [minimumYear, currentYear],
    antiquity: [minimumYear, 499],
    "middle-ages": [500, 1499],
    "early-modern": [1500, 1788],
    modern: [1789, 1999],
    today: [2000, currentYear],
  };
  const range = eraRanges[era];
  if (!range) return;
  selectedStartYear = Math.max(minimumYear, range[0]);
  selectedEndYear = Math.min(currentYear, range[1]);
  if (selectedStartYear > selectedEndYear) {
    selectedStartYear = selectedEndYear = range[1] < minimumYear ? minimumYear : currentYear;
  }
  yearStartInput.value = String(selectedStartYear);
  yearEndInput.value = String(selectedEndYear);
  updateRangeHandleStacking();
  timelineEras.forEach((button) => button.classList.toggle("is-active", button.dataset.era === era));
  updateRangeDisplay();
  updateVisibleStories();
}

function updateRangeHandleStacking(): void {
  const startIsLockedAtMaximum =
    selectedStartYear === selectedEndYear && selectedEndYear === currentYear;
  yearStartInput.style.zIndex = startIsLockedAtMaximum ? "3" : "";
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

function preciseHistoryDate(value: string | undefined): string | undefined {
  const match = value?.match(/^([+-]?\d{4,6})-(\d{2})(?:-(\d{2}))?$/);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = match[3] ? Number(match[3]) : undefined;
  if (!Number.isInteger(year) || month < 1 || month > 12 || (day !== undefined && (day < 1 || day > 31))) {
    return undefined;
  }
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day ?? 1);
  date.setUTCHours(12, 0, 0, 0);
  return date.toLocaleDateString(
    city.lang,
    {
      ...(day !== undefined ? { day: "numeric" as const } : {}),
      month: "long",
      year: "numeric",
      timeZone: "UTC",
      ...(year <= 0 ? { era: "short" as const } : {}),
    },
  );
}

function showStory(properties: MapProperties, fromList = false): void {
  if (!fromList) listStories = undefined;
  activeStoryId = properties.id;
  const news = isNews(properties);
  storyList.hidden = true;
  storyDetail.hidden = false;
  backToListButton.hidden = !fromList;
  storyPanel.classList.add("is-open");
  storyPanel.setAttribute("aria-hidden", "false");
  titleElement.textContent = capitalizeFirstCharacter(properties.title);
  categoryElement.textContent = news ? `News · ${properties.source}` : categoryName(properties.category);
  categoryElement.dataset.category = properties.category;
  newBadgeElement.hidden = !(news && properties.isNew);
  if (news) {
    yearElement.textContent = formatNewsDate(properties.published);
    yearElement.hidden = !yearElement.textContent;
  } else {
    yearElement.textContent = preciseHistoryDate(properties.date) ?? (
      properties.year === undefined ? "" : formatYear(properties.year)
    );
    yearElement.hidden = !yearElement.textContent;
  }
  locationElement.textContent = news
    ? `📍 ${properties.locationName}${properties.precision === "commune" ? " (approximate, commune-level)" : ""}`
    : properties.approximate
      ? "Approximate location"
      : "";
  locationElement.hidden = !locationElement.textContent;
  descriptionElement.textContent = news ? properties.summary : properties.description ?? "";
  imageElement.hidden = news || !properties.image;
  imageElement.onload = null;
  imageElement.onerror = () => {
    imageElement.hidden = true;
  };
  if (!news && properties.image) {
    imageElement.src = properties.image;
    imageElement.alt = properties.title;
  } else {
    imageElement.removeAttribute("src");
  }
  summaryElement.textContent = "";
  summaryElement.hidden = true;
  summaryElement.classList.remove("is-loading");
  wikipediaLink.textContent = "Wikipedia ↗";
  setLink(wikipediaLink, news ? undefined : properties.wikipediaUrl);
  setLink(wikidataLink, news ? undefined : properties.wikidataUrl);
  newsLink.textContent = news ? `Read on ${properties.source} ↗` : "";
  setLink(newsLink, news ? properties.url : undefined);

  if (news || !properties.wikipediaTitle) return;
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

function showStoryList(stories: MapProperties[]): void {
  if (stories.length === 0) return;
  activeStoryId = undefined;
  listStories = stories;
  storyDetail.hidden = true;
  storyList.hidden = false;
  backToListButton.hidden = true;
  storyListTitle.textContent = `${stories.length} ${stories.every(isNews) ? "news" : "stories"} here`;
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

    const listDate = isNews(properties)
      ? formatShortNewsDate(properties.published)
      : properties.year === undefined
        ? ""
        : formatYear(properties.year);
    if (listDate) {
      const year = document.createElement("span");
      year.className = isNews(properties) ? "story-list-date" : "story-list-year";
      year.textContent = listDate;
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

newsPeriod.addEventListener("change", () => {
  void updateNewsPeriod();
});
yearStartInput.addEventListener("input", () => updateRangeFromInputs(yearStartInput));
yearEndInput.addEventListener("input", () => updateRangeFromInputs(yearEndInput));
for (const button of timelineEras) {
  button.addEventListener("click", () => applyEra(button.dataset.era ?? "all"));
}

function addClusteredSource(
  sourceId: "places" | "news",
  clusterLayerId: string,
  clusterCountLayerId: string,
  pointLayerId: string,
  data: FeatureCollection,
): void {
  const clusterProperties =
    sourceId === "news"
      ? {
          newCount: ["+", ["case", ["get", "isNew"], 1, 0]],
        }
      : undefined;
  map.addSource(sourceId, {
    type: "geojson",
    data,
    cluster: true,
    clusterRadius: 40,
    clusterMaxZoom,
    ...(clusterProperties ? { clusterProperties } : {}),
  });
  if (sourceId === "news") {
    map.addLayer({
      id: "news-clusters-new-halo",
      type: "circle",
      source: sourceId,
      filter: ["all", ["has", "point_count"], [">", ["get", "newCount"], 0]],
      paint: {
        "circle-color": "#f5a623",
        "circle-opacity": 0.35,
        "circle-radius": ["+", ["step", ["get", "point_count"], 18, 25, 23, 100, 29], 6],
        "circle-stroke-color": "#f5a623",
        "circle-stroke-width": 2,
      },
    });
    map.addLayer({
      id: "news-points-new-halo",
      type: "circle",
      source: sourceId,
      filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "isNew"], true]],
      paint: {
        "circle-color": "#f5a623",
        "circle-opacity": 0.35,
        "circle-radius": ["+", ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 7], 6],
        "circle-stroke-color": "#f5a623",
        "circle-stroke-width": 2,
      },
    });
  }
  map.addLayer({
    id: clusterLayerId,
    type: "circle",
    source: sourceId,
    filter: ["has", "point_count"],
    paint: {
      "circle-color": sourceId === "news" ? "#7a4fa0" : "#233d36",
      "circle-radius": ["step", ["get", "point_count"], 18, 25, 23, 100, 29],
      "circle-stroke-color": "#fffdf8",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: clusterCountLayerId,
    type: "symbol",
    source: sourceId,
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Open Sans Semibold"],
      "text-size": 12,
    },
    paint: { "text-color": "#ffffff" },
  });
  map.addLayer({
    id: pointLayerId,
    type: "circle",
    source: sourceId,
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": [
        "match",
        ["get", "category"],
        "event",
        "#c85146",
        "heritage",
        "#c48a32",
        "place",
        "#4c83a1",
        "#7a4fa0",
      ],
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 15, 7],
      "circle-stroke-color": "#fffdf8",
      "circle-stroke-width": 1.5,
    },
  });

  map.on("click", clusterLayerId, (event) => {
    const feature = map.queryRenderedFeatures(event.point, { layers: [clusterLayerId] })[0];
    if (!feature) return;
    const clusterId = feature.properties?.cluster_id as number;
    const source = map.getSource(sourceId) as maplibregl.GeoJSONSource;
    const currentZoom = map.getZoom();
    void source.getClusterExpansionZoom(clusterId).then(async (zoom) => {
      const coordinates = (feature.geometry as Point).coordinates as [number, number];
      if (zoom > clusterMaxZoom || currentZoom >= clusterMaxZoom) {
        const leaves = await source.getClusterLeaves(clusterId, 100, 0);
        const stories = leaves.flatMap((leaf) =>
          leaf.properties ? [leaf.properties as MapProperties] : [],
        );
        showStoryList(stories);
      } else {
        map.easeTo({ center: coordinates, zoom });
      }
    });
  });
  map.on("click", pointLayerId, (event) => {
    const features = event.features ?? [];
    const stories = [
      ...new Map(
        features.flatMap((feature) =>
          feature.properties
            ? [[(feature.properties as MapProperties).id, feature.properties as MapProperties] as const]
            : [],
        ),
      ).values(),
    ];
    if (features.length === 1) {
      if (stories[0]) showStory(stories[0]);
    } else if (features.length > 1) {
      showStoryList(stories);
    }
  });
  for (const layer of [clusterLayerId, pointLayerId]) {
    map.on("mouseenter", layer, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", layer, () => {
      map.getCanvas().style.cursor = "";
    });
  }
}

function updateCountsAndStatus(): void {
  const counts: Record<StoryCategory, number> = { event: 0, heritage: 0, place: 0 };
  for (const feature of collection?.features ?? []) counts[feature.properties.category] += 1;
  for (const [category, count] of Object.entries(counts)) {
    const element = document.querySelector<HTMLElement>(`[data-count="${category}"]`);
    if (element) element.textContent = String(count);
  }
  const newsCount = newsCollection?.features.length ?? 0;
  const countElement = document.querySelector<HTMLElement>('[data-count="news"]');
  if (countElement) countElement.textContent = String(newsCount);
  status.textContent = `${collection?.features.length ?? 0} stories · ${newsCount} news`;
}

map.on("load", async () => {
  try {
    const response = await fetch(`/api/places?city=${encodeURIComponent(city.id)}`);
    if (!response.ok) {
      const result = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(result?.error ?? `Request failed (${response.status})`);
    }
    collection = (await response.json()) as PlacesCollection;
    const newsRequest = fetch(`/api/news?city=${encodeURIComponent(city.id)}`)
      .then(async (newsResponse) => {
        if (!newsResponse.ok) throw new Error(`News request failed (${newsResponse.status})`);
        return (await newsResponse.json()) as NewsCollection;
      })
      .catch(() => undefined);
    initializeTimeline(collection.features.map((feature) => feature.properties));
    addClusteredSource(
      "places",
      "places-clusters",
      "places-cluster-count",
      "places-points",
      collection as FeatureCollection,
    );
    updateCountsAndStatus();
    updateVisibleStories();

    defaultNewsCollection = (await newsRequest) ?? {
      type: "FeatureCollection",
      updatedAt: "",
      features: [],
    };
    newsCollection = defaultNewsCollection;
    newsMapFeatures = markNewsAsNew(newsCollection.features, Date.now());
    addClusteredSource(
      "news",
      "news-clusters",
      "news-cluster-count",
      "news-points",
      { type: "FeatureCollection", features: newsMapFeatures } as FeatureCollection,
    );
    updateCountsAndStatus();
    updateVisibleStories();
    if (!newsCollection.updatedAt) {
      status.title = "News could not be loaded";
      status.classList.add("is-error");
    } else if (newsPeriod.value === "365" || newsPeriod.value === "all") {
      void updateNewsPeriod();
    }
  } catch (error) {
    status.textContent =
      error instanceof Error ? `Stories could not be loaded: ${error.message}` : "Stories could not be loaded.";
    status.classList.add("is-error");
  }
});
