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
  landmarkStopwords: string[];
  newsLandmarks: {
    names: string[];
    lat: number;
    lon: number;
  }[];
  newsFeeds: {
    id: string;
    name: string;
    url: string;
    linkHosts: string[];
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
    landmarkStopwords: [
      "Loire",
      "Loiret",
      "Orléanais",
      "Centre-Val de Loire",
      "Sologne",
      "Beauce",
      "Val de Loire",
      "Île-de-France",
      "France",
      "Forêt d'Orléans",
    ],
    newsLandmarks: [
      { names: ["CO'Met", "CO’Met"], lat: 47.871842, lon: 1.913896 },
      {
        names: ["Zénith d'Orléans", "Zénith d’Orléans", "Zénith"],
        lat: 47.871842,
        lon: 1.913896,
      },
      {
        names: [
          "CADO",
          "Théâtre d'Orléans",
          "Théâtre d’Orléans",
          "Scène nationale d'Orléans",
        ],
        lat: 47.904523,
        lon: 1.914453,
      },
      {
        names: ["Médiathèque d'Orléans", "Médiathèque d’Orléans"],
        lat: 47.907428,
        lon: 1.900646,
      },
      { names: ["Saint-Marceau"], lat: 47.892, lon: 1.9048 },
      {
        names: ["La Source", "Orléans-la-Source", "Orléans La Source"],
        lat: 47.832919,
        lon: 1.934538,
      },
      { names: ["Argonne"], lat: 47.913868, lon: 1.933379 },
      { names: ["Blossières"], lat: 47.920725, lon: 1.895681 },
      {
        names: ["quartier de la Madeleine", "faubourg Madeleine"],
        lat: 47.899143,
        lon: 1.876442,
      },
      {
        names: ["Parc floral de la Source", "Parc floral"],
        lat: 47.8475,
        lon: 1.937778,
      },
      {
        names: [
          "CHU d'Orléans",
          "CHR d'Orléans",
          "CHU d’Orléans",
          "CHR d’Orléans",
          "hôpital d'Orléans",
          "hôpital d’Orléans",
        ],
        lat: 47.836715,
        lon: 1.920305,
      },
      { names: ["Gare des Aubrais", "Les Aubrais"], lat: 47.926667, lon: 1.906667 },
      {
        names: [
          "Musée des Beaux-Arts d'Orléans",
          "Musée des Beaux-Arts d’Orléans",
          "MBA d'Orléans",
        ],
        lat: 47.9025881,
        lon: 1.9095665,
      },
      {
        names: ["Université d'Orléans", "Université d’Orléans", "campus de La Source"],
        lat: 47.843597,
        lon: 1.934404,
      },
    ],
    newsFeeds: [
      {
        id: "france3",
        name: "France 3 Centre-Val de Loire",
        url: "https://france3-regions.franceinfo.fr/centre-val-de-loire/loiret/orleans/rss",
        linkHosts: ["franceinfo.fr"],
      },
      {
        id: "ici",
        name: "ici Orléans",
        url: "https://www.francebleu.fr/rss/orleans/a-la-une.xml",
        linkHosts: ["ici.fr", "francebleu.fr"],
      },
      {
        id: "magcentre",
        name: "Magcentre",
        url: "https://www.magcentre.fr/feed/",
        linkHosts: ["magcentre.fr"],
      },
    ],
  },
};

export const defaultCity = "orleans";
