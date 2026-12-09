export const eventsQuery = `SELECT ?item ?itemLabel ?itemDescription (MIN(?d) AS ?date) (SAMPLE(?c) AS ?coord) (SAMPLE(?lc) AS ?locCoord) (SAMPLE(?article) AS ?wp) WHERE {
  { ?item wdt:P276 wd:{{CITY_QID}} . } UNION { ?item wdt:P276 ?l0 . ?l0 wdt:P131 wd:{{CITY_QID}} . } UNION { wd:{{CITY_QID}} wdt:P793 ?item . }
  { ?item wdt:P585 ?d } UNION { ?item wdt:P580 ?d }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279?/wdt:P279?/wdt:P279? wd:Q13406554 . }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279?/wdt:P279?/wdt:P279? wd:Q2020153 . }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279?/wdt:P279?/wdt:P279? wd:Q27020041 . }
  FILTER NOT EXISTS { ?item wdt:P31/wdt:P279?/wdt:P279?/wdt:P279? wd:Q27968055 . }
  FILTER NOT EXISTS { VALUES ?excludedType { wd:Q3890208 wd:Q35823051 } ?item wdt:P31 ?excludedType . }
  OPTIONAL { ?item wdt:P625 ?c }
  OPTIONAL { ?item wdt:P276 ?loc . ?loc wdt:P625 ?lc . }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://{{LANG}}.wikipedia.org/> . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "{{LANG}},en". }
} GROUP BY ?item ?itemLabel ?itemDescription
HAVING (BOUND(?wp) || YEAR(MIN(?d)) < 1900)
LIMIT 500`;
