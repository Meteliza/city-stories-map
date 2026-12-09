export const placesQuery = `SELECT ?item ?itemLabel ?itemDescription ?coord ?image ?article ?heritage ?inception ?pointInTime ?startTime (GROUP_CONCAT(DISTINCT STRAFTER(STR(?type), "entity/"); separator=",") AS ?types) WHERE {
  SERVICE wikibase:around { ?item wdt:P625 ?coord . bd:serviceParam wikibase:center "Point({{LON}} {{LAT}})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "{{RADIUS_KM}}" . }
  OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://{{LANG}}.wikipedia.org/> . }
  OPTIONAL { ?item wdt:P1435 ?h . BIND(true AS ?heritage) }
  FILTER(BOUND(?article) || BOUND(?heritage))
  OPTIONAL { ?item wdt:P31 ?type . }
  OPTIONAL { ?item wdt:P18 ?image . }
  OPTIONAL { ?item wdt:P571 ?inception . }
  OPTIONAL { ?item wdt:P585 ?pointInTime . }
  OPTIONAL { ?item wdt:P580 ?startTime . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "{{LANG}},en". }
} GROUP BY ?item ?itemLabel ?itemDescription ?coord ?image ?article ?heritage ?inception ?pointInTime ?startTime LIMIT 3000`;
