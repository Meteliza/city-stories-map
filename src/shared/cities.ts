export interface City {
  id: string;
  name: string;
  center: {
    lat: number;
    lon: number;
  };
  zoom: number;
  radiusKm: number;
  lang: string;
}

export const cities: Record<string, City> = {
  orleans: {
    id: "orleans",
    name: "Orléans",
    center: { lat: 47.9029, lon: 1.9093 },
    zoom: 14,
    radiusKm: 5,
    lang: "fr",
  },
};

export const defaultCity = "orleans";
