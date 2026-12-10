import { Bank, CastleTurret, Coffee, Mountains, PaintBrush, Ticket, Tree } from '@phosphor-icons/react'

// Suggestion categories: how to find them in OpenStreetMap (Overpass filters),
// how to recognise them in Wikipedia descriptions, and how long people usually stay.

export const CATEGORIES = [
  {
    key: 'view',
    Icon: Mountains,
    label: 'Viewpoints',
    dwell: 15,
    osm: ['["tourism"="viewpoint"]', '["natural"="peak"]["name"]'],
    words: /viewpoint|lookout|tower|peak|summit|hill|mount/i,
  },
  {
    key: 'nature',
    Icon: Tree,
    label: 'Nature',
    dwell: 30,
    osm: [
      '["natural"~"^(waterfall|spring|beach|cave_entrance|arch|gorge)$"]',
      '["leisure"~"^(park|garden|nature_reserve)$"]',
      '["waterway"="waterfall"]',
    ],
    words: /park|garden|lake|forest|waterfall|falls|beach|nature|reserve|river|cave|gorge|valley|island/i,
  },
  {
    key: 'historic',
    Icon: CastleTurret,
    label: 'History',
    dwell: 30,
    osm: [
      '["historic"~"^(castle|ruins|fort|archaeological_site|monument|manor|city_gate|tower|monastery)$"]',
      '["building"~"^(cathedral)$"]',
    ],
    words: /castle|palace|ruin|fort|monument|cathedral|abbey|monastery|historic|archaeolog|church|temple|shrine|mosque|synagogue|gate|manor/i,
  },
  {
    key: 'museum',
    Icon: Bank,
    label: 'Museums',
    dwell: 60,
    osm: ['["tourism"~"^(museum|gallery)$"]'],
    words: /museum|gallery|exhibition/i,
  },
  {
    key: 'fun',
    Icon: Ticket,
    label: 'Attractions',
    dwell: 45,
    osm: ['["tourism"~"^(attraction|theme_park|zoo|aquarium)$"]'],
    words: null, // fallback for anything notable we can't classify
  },
  {
    key: 'art',
    Icon: PaintBrush,
    label: 'Street art',
    dwell: 10,
    osm: ['["tourism"="artwork"]["artwork_type"!~"^(bust|plaque)$"]'],
    words: /sculpture|statue|mural|artwork|installation|fountain/i,
  },
  {
    key: 'food',
    Icon: Coffee,
    label: 'Bites',
    dwell: 30,
    osm: ['["amenity"~"^(cafe|ice_cream|marketplace)$"]', '["shop"="bakery"]'],
    words: /market|café|cafe|restaurant|bakery|brewery|winery/i,
  },
]

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]))

export function classifyText(text) {
  for (const c of CATEGORIES) if (c.words && c.words.test(text)) return c.key
  return 'fun'
}

// Classify an OSM element by its tags.
export function classifyTags(t) {
  if (t.tourism === 'viewpoint' || t.natural === 'peak') return 'view'
  if (t.tourism === 'museum' || t.tourism === 'gallery') return 'museum'
  if (t.tourism === 'artwork') return 'art'
  if (t.historic || t.building === 'cathedral') return 'historic'
  if (t.amenity || t.shop) return 'food'
  if (t.natural || t.leisure || t.waterway) return 'nature'
  return 'fun'
}
