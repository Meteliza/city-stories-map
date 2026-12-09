export interface LanguageRules {
  isPlaceEntity(normalized: string): boolean;
  streetCandidate(text: string): string | undefined;
  landmarkCaseSensitive(title: string): boolean;
}

const FRENCH_PLACE_TYPE_WORDS = [
  "rue",
  "avenue",
  "boulevard",
  "bd",
  "place",
  "quai",
  "allee",
  "chemin",
  "route",
  "impasse",
  "pont",
  "stade",
  "theatre",
  "salle",
  "parc",
  "jardin",
  "gare",
  "lycee",
  "college",
  "ecole",
  "universite",
  "eglise",
  "cathedrale",
  "basilique",
  "musee",
  "hopital",
  "clinique",
  "quartier",
  "faubourg",
  "complexe",
  "gymnase",
  "piscine",
  "mediatheque",
  "chateau",
  "abbaye",
  "halle",
  "marche",
  "zenith",
  "campus",
  "zac",
  "etang",
  "ile",
  "foret",
];
const FRENCH_PLACE_TYPE_PATTERN = new RegExp(
  `(^|[^\\p{L}\\p{N}])(?:${FRENCH_PLACE_TYPE_WORDS.join("|")})(?=$|[^\\p{L}\\p{N}])`,
  "u",
);
const FRENCH_PLACE_FUNCTION_WORDS = new Set([
  ...FRENCH_PLACE_TYPE_WORDS,
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "l",
  "d",
  "au",
  "aux",
  "et",
  "en",
  "sur",
]);
const frenchRules: LanguageRules = {
  landmarkCaseSensitive: () => false,
  isPlaceEntity(normalized) {
    if (!FRENCH_PLACE_TYPE_PATTERN.test(normalized)) return false;
    const tokens = normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
    return tokens.some((token) => !FRENCH_PLACE_FUNCTION_WORDS.has(token));
  },
  streetCandidate(text) {
    const keywords =
      /(^|[^\p{L}\p{N}])(rue|place|quai|avenue|boulevard|faubourg|allée|pont|parc|square|quartier|mail)(?=$|[^\p{L}\p{N}])/giu;
    const connector = /^\s*(?:(?:de\s+la|de\s+l[’']|du|des|de|d[’'])\s*)?/iu;
    const capitalizedName =
      /^[\p{Lu}][\p{L}\p{M}'’\-]*(?:\s+[\p{Lu}][\p{L}\p{M}'’\-]*){0,4}/u;

    for (const match of text.matchAll(keywords)) {
      const keyword = match[2];
      const tail = text.slice((match.index ?? 0) + match[0].length);
      const article = tail.match(connector)?.[0] ?? "";
      const name = tail.slice(article.length).match(capitalizedName)?.[0];
      if (name) return `${keyword}${article}${name}`.trim();
    }
    return undefined;
  },
};

const GERMAN_SUFFIXES = new Set(
  [
    "strasse",
    "straße",
    "str",
    "platz",
    "allee",
    "damm",
    "weg",
    "ufer",
    "ring",
    "chaussee",
    "gasse",
    "brucke",
    "bahnhof",
    "park",
    "garten",
    "kirche",
    "dom",
    "museum",
    "schloss",
    "theater",
    "stadion",
    "arena",
    "halle",
    "markt",
    "tor",
    "see",
    "insel",
    "viertel",
    "kiez",
    "krankenhaus",
    "klinikum",
    "universitat",
    "hochschule",
    "schule",
    "gymnasium",
    "rathaus",
    "flughafen",
    "oper",
    "friedhof",
    "kanal",
    "hafen",
    "turm",
    "zentrum",
    "center",
    "siedlung",
  ].map((word) => word.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("de")),
);
const GERMAN_FUNCTION_WORDS = new Set(
  "der die das den dem des am an im in zum zur und von vom bei"
    .split(" ")
    .map((word) => word.toLocaleLowerCase("de")),
);
const GERMAN_LEADING_ARTICLES = new Set(
  "der die das den dem des ein eine einen einem einer eines".split(" "),
);
const GERMAN_STREET_PATTERNS = [
  /(^|[^\p{L}\p{N}])((?:\p{Lu}[\p{Ll}ß]*-)+(?:Straße|Strasse|Platz|Allee|Damm|Weg|Ufer|Ring|Chaussee|Gasse|Brücke))(?=$|[^\p{L}\p{N}])/gu,
  /(^|[^\p{L}\p{N}-])(\p{Lu}[\p{Ll}ß]*(?:straße|strasse|platz|allee|damm|weg|ufer|ring|chaussee|gasse|brücke))(?=$|[^\p{L}\p{N}])/gu,
  /(^|[^\p{L}\p{N}])(\p{Lu}[\p{Ll}ß]+er\s+(?:Straße|Strasse|Platz|Allee|Damm|Weg|Ufer|Ring|Chaussee|Brücke))(?=$|[^\p{L}\p{N}])/gu,
];
const germanRules: LanguageRules = {
  landmarkCaseSensitive(title) {
    const firstWord = title.split(/\s+/u)[0]?.toLocaleLowerCase("de");
    return GERMAN_LEADING_ARTICLES.has(firstWord ?? "");
  },
  isPlaceEntity(normalized) {
    const tokens =
      normalized
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLocaleLowerCase("de")
        .match(/[\p{L}\p{N}]+/gu) ?? [];
    if (
      tokens.some((token) =>
        [...GERMAN_SUFFIXES].some(
          (suffix) => token.endsWith(suffix) && token.length > suffix.length,
        ),
      )
    ) {
      return true;
    }
    return tokens.some(
      (token, index) =>
        GERMAN_SUFFIXES.has(token) &&
        tokens.some(
          (other, otherIndex) =>
            otherIndex !== index &&
            !GERMAN_SUFFIXES.has(other) &&
            !GERMAN_FUNCTION_WORDS.has(other),
        ),
    );
  },
  streetCandidate(text) {
    const matches = GERMAN_STREET_PATTERNS.flatMap((pattern) =>
      [...text.matchAll(pattern)].map((match) => ({
        index: (match.index ?? 0) + (match[1]?.length ?? 0),
        candidate: match[2],
      })),
    );
    return matches.sort((first, second) => first.index - second.index)[0]?.candidate;
  },
};
const unsupportedRules: LanguageRules = {
  isPlaceEntity: () => false,
  streetCandidate: () => undefined,
  landmarkCaseSensitive: () => false,
};

export function languageRules(lang: string): LanguageRules {
  if (lang === "fr") return frenchRules;
  if (lang === "de") return germanRules;
  return unsupportedRules;
}
