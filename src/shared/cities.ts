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
  countryCode: string;
  gazetteer: { source: "fr-geo-api"; departmentCode: string } | { source: "wikidata" };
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
    countryCode: "fr",
    gazetteer: { source: "fr-geo-api", departmentCode: "45" },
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
  tours: {
    id: "tours",
    name: "Tours",
    wikidataId: "Q288",
    center: { lat: 47.392778, lon: 0.688333 },
    zoom: 14,
    radiusKm: 5,
    lang: "fr",
    countryCode: "fr",
    gazetteer: { source: "fr-geo-api", departmentCode: "37" },
    newsRadiusKm: 30,
    landmarkStopwords: [
      "Loire",
      "Cher",
      "Touraine",
      "Indre-et-Loire",
      "Centre-Val de Loire",
      "Val de Loire",
      "Île-de-France",
      "France",
      "Université de Tours",
    ],
    newsLandmarks: [
      { names: ["Gare de Tours"], lat: 47.3892107, lon: 0.6931425 },
      {
        names: ["Place Plumereau", "place Plum'", "place Plum’", "Vieux-Tours", "Vieux Tours"],
        lat: 47.3944429,
        lon: 0.6817255,
      },
      { names: ["Hôpital Bretonneau", "CHU Bretonneau"], lat: 47.3877087, lon: 0.6693399 },
      { names: ["Hôpital Trousseau", "CHU Trousseau"], lat: 47.3479501, lon: 0.7096123 },
      { names: ["Hôpital Clocheville", "CHU Clocheville"], lat: 47.3900019, lon: 0.6805407 },
      { names: ["Stade de la Vallée du Cher"], lat: 47.3760596, lon: 0.7282806 },
      {
        names: ["Grand Théâtre de Tours", "Opéra de Tours"],
        lat: 47.3945672,
        lon: 0.6899267,
      },
      { names: ["Musée des Beaux-Arts de Tours"], lat: 47.3952615, lon: 0.6950592 },
      {
        names: ["Halles de Tours", "place Gaston-Paillhou"],
        lat: 47.3918271,
        lon: 0.6808302,
      },
      { names: ["Place Jean-Jaurès"], lat: 47.3895541, lon: 0.6891169 },
      { names: ["Pont Wilson"], lat: 47.3991151, lon: 0.6852331 },
      { names: ["quartier des Fontaines"], lat: 47.3682533, lon: 0.7077791 },
      { names: ["Rives du Cher"], lat: 47.3725387, lon: 0.6882548 },
      { names: ["Deux-Lions", "Deux Lions"], lat: 47.3670914, lon: 0.6822252 },
      {
        names: ["Parc des expositions de Tours", "Parc Expo de Tours"],
        lat: 47.3772326,
        lon: 0.722104,
      },
      {
        names: ["site des Tanneurs", "fac des Tanneurs", "Tanneurs"],
        lat: 47.3963425,
        lon: 0.6816572,
      },
      { names: ["Cathédrale Saint-Gatien"], lat: 47.3955824, lon: 0.6944564 },
      { names: ["Basilique Saint-Martin"], lat: 47.3929032, lon: 0.6829664 },
      {
        names: ["Hôtel de ville de Tours", "mairie de Tours"],
        lat: 47.3910471,
        lon: 0.6896887,
      },
      {
        names: ["Gare de Saint-Pierre-des-Corps"],
        lat: 47.3857174,
        lon: 0.7238281,
      },
      { names: ["Place Anatole-France"], lat: 47.3967369, lon: 0.6862215 },
    ],
    newsFeeds: [
      {
        id: "france3",
        name: "France 3 Centre-Val de Loire",
        url: "https://france3-regions.franceinfo.fr/centre-val-de-loire/indre-loire/tours/rss",
        linkHosts: ["franceinfo.fr"],
      },
      {
        id: "ici",
        name: "ici Touraine",
        url: "https://www.francebleu.fr/rss/touraine/a-la-une.xml",
        linkHosts: ["ici.fr", "francebleu.fr"],
      },
      {
        id: "infotours",
        name: "Info-Tours",
        url: "https://www.info-tours.fr/feed/",
        linkHosts: ["info-tours.fr"],
      },
      {
        id: "magcentre",
        name: "Magcentre",
        url: "https://www.magcentre.fr/feed/",
        linkHosts: ["magcentre.fr"],
      },
    ],
  },
  blois: {
    id: "blois",
    name: "Blois",
    wikidataId: "Q160927",
    center: { lat: 47.593056, lon: 1.327222 },
    zoom: 14,
    radiusKm: 5,
    lang: "fr",
    countryCode: "fr",
    gazetteer: { source: "fr-geo-api", departmentCode: "41" },
    newsRadiusKm: 30,
    landmarkStopwords: [
      "Loire",
      "Loir-et-Cher",
      "Blésois",
      "Sologne",
      "Beauce",
      "Centre-Val de Loire",
      "Val de Loire",
      "Forêt de Blois",
      "Île-de-France",
      "France",
    ],
    newsLandmarks: [
      {
        names: ["Château royal de Blois", "château de Blois"],
        lat: 47.5855886,
        lon: 1.330242,
      },
      { names: ["Maison de la Magie"], lat: 47.5864318, lon: 1.3331262 },
      { names: ["Halle aux grains"], lat: 47.590197, lon: 1.3356574 },
      {
        names: [
          "nouveau théâtre de Blois",
          "nouveau théâtre",
          "avenue du Maréchal-Maunoury",
          "avenue Maunoury",
        ],
        lat: 47.591069,
        lon: 1.335663,
      },
      {
        names: ["gare de Blois", "gare de Blois-Chambord"],
        lat: 47.5854565,
        lon: 1.3237739,
      },
      { names: ["Cathédrale Saint-Louis"], lat: 47.5884972, lon: 1.3365093 },
      { names: ["Pont Jacques-Gabriel"], lat: 47.585067, lon: 1.3375685 },
      { names: ["Fondation du doute"], lat: 47.5892168, lon: 1.3290295 },
      {
        names: [
          "Centre hospitalier Simone-Veil",
          "Centre hospitalier Simone Veil",
          "hôpital de Blois",
        ],
        lat: 47.603555,
        lon: 1.3436273,
      },
      { names: ["quartier Vienne", "Blois-Vienne"], lat: 47.5745786, lon: 1.336052 },
      {
        names: ["quartiers nord de Blois", "quartier Nord"],
        lat: 47.5953022,
        lon: 1.301033,
      },
      {
        names: ["Hôtel de ville de Blois", "mairie de Blois"],
        lat: 47.5885533,
        lon: 1.3371001,
      },
      { names: ["Église Saint-Nicolas"], lat: 47.5841765, lon: 1.3314176 },
      { names: ["Escalier Denis-Papin"], lat: 47.5878444, lon: 1.333413 },
      { names: ["Place Louis-XII"], lat: 47.5858436, lon: 1.3335074 },
      { names: ["Place de la Résistance"], lat: 47.586104, lon: 1.3359912 },
    ],
    newsFeeds: [
      {
        id: "france3",
        name: "France 3 Centre-Val de Loire",
        url: "https://france3-regions.franceinfo.fr/centre-val-de-loire/loir-cher/blois/rss",
        linkHosts: ["franceinfo.fr"],
      },
      {
        id: "villeblois",
        name: "Ville de Blois",
        url: "https://www.blois.fr/info.xml",
        linkHosts: ["blois.fr"],
      },
      {
        id: "magcentre",
        name: "Magcentre",
        url: "https://www.magcentre.fr/feed/",
        linkHosts: ["magcentre.fr"],
      },
    ],
  },
  berlin: {
    id: "berlin",
    name: "Berlin",
    wikidataId: "Q64",
    center: { lat: 52.52, lon: 13.405 },
    zoom: 14,
    radiusKm: 5,
    lang: "de",
    countryCode: "de",
    gazetteer: { source: "wikidata" },
    newsRadiusKm: 30,
    landmarkStopwords: [
      "Berlin",
      "Brandenburg",
      "Berlin-Brandenburg",
      "Deutschland",
      "Spree",
      "Havel",
      "Europa",
    ],
    newsLandmarks: [],
    newsFeeds: [
      {
        id: "rbb24",
        name: "rbb24",
        url: "https://www.rbb24.de/aktuell/index.xml/feed=rss.xml",
        linkHosts: ["rbb24.de"],
      },
      {
        id: "tagesspiegel",
        name: "Tagesspiegel",
        url: "https://www.tagesspiegel.de/contentexport/feed/berlin",
        linkHosts: ["tagesspiegel.de"],
      },
      {
        id: "taz",
        name: "taz Berlin",
        url: "https://taz.de/Berlin/!p4649;rss/",
        linkHosts: ["taz.de"],
      },
    ],
  },
};

export const defaultCity = "orleans";

export function enabledCities(option: string | undefined): City[] {
  const ids = new Set((option ?? "").split(",").map((id) => id.trim()).filter(Boolean));
  const configured = Object.values(cities);
  if (ids.size === 0) return configured;

  for (const id of ids) {
    if (!configured.some((city) => city.id === id)) {
      throw new Error(`Unknown city id in CITIES: ${id}`);
    }
  }
  return configured.filter((city) => ids.has(city.id));
}

export function resolveDefaultCity(enabled: City[], option: string | undefined): City {
  const requested = option?.trim();
  if (requested) {
    const city = enabled.find((candidate) => candidate.id === requested);
    if (!city) throw new Error(`DEFAULT_CITY is not enabled: ${requested}`);
    return city;
  }

  const preferred = enabled.find((city) => city.id === defaultCity);
  if (preferred) return preferred;
  if (enabled[0]) return enabled[0];
  throw new Error("No cities are enabled");
}
