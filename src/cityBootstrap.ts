import type { City } from "./shared/cities";

export interface CityBootstrap {
  city: City;
  enabledCities: City[];
}

declare global {
  interface Window {
    cityStoriesMapBootstrap?: CityBootstrap;
  }
}
