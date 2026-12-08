export interface City {
  id: string;
  name: string;
  wikidataId: string;
  center: {
    lat: number;
    lon: number;
  };
  zoom: number;
  radiusKm: number;
  lang: string;
  departmentCode: string;
  newsRadiusKm: number;
  newsFeeds: {
    id: string;
    name: string;
    url: string;
  }[];
}

export const cities: Record<string, City> = {
  orleans: {
    id: "orleans",
    name: "Orléans",
    wikidataId: "Q6548",
    center: { lat: 47.9029, lon: 1.9093 },
    zoom: 14,
    radiusKm: 5,
    lang: "fr",
    departmentCode: "45",
    newsRadiusKm: 30,
    newsFeeds: [
      {
        id: "france3",
        name: "France 3 Centre-Val de Loire",
        url: "https://france3-regions.franceinfo.fr/centre-val-de-loire/loiret/orleans/rss",
      },
      {
        id: "ici",
        name: "ici Orléans",
        url: "https://www.francebleu.fr/rss/orleans/a-la-une.xml",
      },
      {
        id: "magcentre",
        name: "Magcentre",
        url: "https://www.magcentre.fr/feed/",
      },
    ],
  },
};

export const defaultCity = "orleans";
