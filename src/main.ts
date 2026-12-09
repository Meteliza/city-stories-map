import { cities, defaultCity } from "./shared/cities";
import type { City } from "./shared/cities";
import type { CityBootstrap } from "./cityBootstrap";

interface CityDirectory {
  defaultCity: City;
  cities: City[];
}

async function loadCityDirectory(): Promise<CityDirectory> {
  try {
    const response = await fetch("/api/cities");
    if (!response.ok) throw new Error(`City configuration request failed (${response.status})`);
    const data = (await response.json()) as { defaultCity?: unknown; cities?: unknown };
    if (
      typeof data.defaultCity !== "string" ||
      !Array.isArray(data.cities) ||
      !data.cities.every((id) => typeof id === "string")
    ) {
      throw new Error("Invalid city configuration");
    }

    const configuredCities = Object.values(cities);
    const enabled = data.cities.map((id) =>
      configuredCities.find((configuredCity) => configuredCity.id === id),
    );
    if (enabled.length === 0 || enabled.some((configuredCity) => !configuredCity)) {
      throw new Error("Invalid city configuration");
    }
    const enabledCities = enabled.filter((configuredCity): configuredCity is City =>
      Boolean(configuredCity),
    );
    const configuredDefault = enabledCities.find(
      (configuredCity) => configuredCity.id === data.defaultCity,
    );
    if (!configuredDefault) throw new Error("Invalid default city configuration");
    return { cities: enabledCities, defaultCity: configuredDefault };
  } catch {
    return { cities: Object.values(cities), defaultCity: cities[defaultCity] };
  }
}

async function startApp(): Promise<void> {
  const directory = await loadCityDirectory();
  const requestedCityId = new URLSearchParams(location.search).get("city");
  const city =
    directory.cities.find((configuredCity) => configuredCity.id === requestedCityId) ??
    directory.defaultCity;
  const bootstrap: CityBootstrap = { city, enabledCities: directory.cities };
  window.cityStoriesMapBootstrap = bootstrap;
  await import("./app");
}

void startApp();
