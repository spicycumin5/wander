import { fetchJSON } from './http.js'
import { CATEGORIES, classifyTags, classifyText } from '../lib/categories.js'
import { haversine, samplePoints } from '../lib/geo.js'
import { DAY, cached } from '../lib/persist.js'

// Free sources, merged:
//  • Overpass (OpenStreetMap) — great for hidden gems: viewpoints, waterfalls, street art…
//  • Nominatim — the same OpenStreetMap places by type, used when Overpass is down.
//  • Wikipedia geosearch — notable places, with photos and a one-line description.
// Overpass mirrors are flaky, so we try several and remember the one that worked.
// Results are cached in the browser for a week (and used stale if everything fails).
const OVERPASS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
]
let preferred = 0

const cache = new Map()

/**
 * @param {{ line?: [number,number][], center?: {lat,lng}, radius: number }} area  radius in metres
 */
export async function getPois(area, signal, onPartial) {
  const key = JSON.stringify(area.line ? samplePoints(area.line, 12) : area.center) + area.radius
  if (cache.has(key)) return cache.get(key)
  const list = await cached('pois', key, 7 * DAY, () => fetchPois(area, signal, onPartial), { max: 8, keep: (l) => l.length > 0 })
  cache.set(key, list)
  return list
}

async function fetchPois(area, signal, onPartial) {
  // Wikipedia is fast; Overpass can take a while — show Wikipedia's ideas first.
  const wikiP = wikipedia(area, signal)
  if (onPartial) wikiP.then((w) => !signal?.aborted && onPartial(merge([], w))).catch(() => {})
  // OpenStreetMap places: Overpass first; if every mirror fails, Nominatim by type.
  const osmP = overpass(area, signal).catch((e) => {
    if (signal?.aborted) throw e
    return nominatim(area, signal)
  })
  const [osm, wiki] = await Promise.allSettled([osmP, wikiP])
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
  const a = osm.status === 'fulfilled' ? osm.value : []
  const b = wiki.status === 'fulfilled' ? wiki.value : []
  if (!a.length && !b.length && osm.status === 'rejected' && wiki.status === 'rejected') {
    throw new Error('No suggestion source reachable')
  }
  return merge(a, b)
}

// ---------- Overpass ----------

function aroundClause(area) {
  if (area.line) {
    const pts = samplePoints(area.line, 60)
    return `around:${area.radius},${pts.map(([la, ln]) => `${la.toFixed(5)},${ln.toFixed(5)}`).join(',')}`
  }
  return `around:${area.radius},${area.center.lat.toFixed(5)},${area.center.lng.toFixed(5)}`
}

async function overpass(area, signal) {
  const around = aroundClause(area)
  // One output statement per category so a flood of cafés can't crowd out castles.
  const blocks = CATEGORIES.map(
    (c) => `(${c.osm.map((f) => `nwr(${around})${f}["name"];`).join('')});out center tags 50;`,
  ).join('\n')
  const query = `[out:json][timeout:20];\n${blocks}`
  const data = await overpassQuery(query, signal, 30000)
  return data.elements.map(fromOsm).filter(Boolean)
}

/** Run an Overpass query, trying mirrors in turn and remembering the one that worked. */
export async function overpassQuery(query, signal, timeoutMs = 30000) {
  let lastErr
  for (let n = 0; n < OVERPASS.length; n++) {
    const i = (preferred + n) % OVERPASS.length
    try {
      const data = await fetchJSON(OVERPASS[i], {
        method: 'POST',
        body: new URLSearchParams({ data: query }),
        signal,
        timeoutMs,
      })
      if (!Array.isArray(data.elements)) throw new Error('bad response')
      preferred = i
      return data
    } catch (e) {
      if (signal?.aborted) throw e
      lastErr = e
    }
  }
  throw lastErr
}

function fromOsm(el) {
  const t = el.tags || {}
  const lat = el.lat ?? el.center?.lat
  const lng = el.lon ?? el.center?.lon
  const name = t['name:en'] || t.name
  if (lat == null || !name) return null
  const cat = classifyTags(t)
  const kind =
    t.historic || t.natural || t.leisure || t.tourism || t.amenity || t.shop || t.waterway || ''
  const blurb =
    t['description:en'] ||
    t.description ||
    [kind.replace(/_/g, ' '), t.heritage ? 'heritage site' : '', t.ele ? `${t.ele} m` : '']
      .filter(Boolean)
      .join(' · ')
  return {
    id: `${el.type}/${el.id}`,
    lat,
    lng,
    name,
    cat,
    blurb,
    famous: Boolean(t.wikipedia || t.wikidata),
    // OSM stores Wikipedia links as "lang:Title"; used to fetch a photo and summary on demand.
    wiki: t.wikipedia && /^[a-z-]+:/.test(t.wikipedia) ? t.wikipedia : null,
    thumb: null,
    url: t.website || null,
    hours: t.opening_hours || '',
  }
}

// ---------- Nominatim (fallback) ----------

// Search phrases per category; Nominatim turns these into OSM type lookups.
const PHRASES = {
  view: ['viewpoint', 'peak'],
  nature: ['park', 'garden', 'waterfall', 'nature reserve'],
  historic: ['castle', 'monument', 'ruins', 'memorial'],
  museum: ['museum', 'gallery'],
  fun: ['attraction', 'zoo'],
  art: ['artwork', 'arts centre'],
  food: ['cafe', 'bakery', 'marketplace'],
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function bboxOf(area) {
  const pts = area.line ? samplePoints(area.line, 60).map(([lat, lng]) => ({ lat, lng })) : [area.center]
  const pad = area.radius / 1000
  const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length
  const dLat = pad / 111
  const dLng = pad / (111 * Math.cos((lat0 * Math.PI) / 180))
  const lats = pts.map((p) => p.lat)
  const lngs = pts.map((p) => p.lng)
  return { pts, box: [Math.min(...lngs) - dLng, Math.max(...lats) + dLat, Math.max(...lngs) + dLng, Math.min(...lats) - dLat] }
}

/** OSM places by type via Nominatim, one request per second (its usage policy). */
async function nominatim(area, signal) {
  const { pts, box } = bboxOf(area)
  const out = []
  let ok = 0
  for (const cat of CATEGORIES) {
    for (const phrase of PHRASES[cat.key] || []) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
      const params = new URLSearchParams({
        q: phrase,
        format: 'jsonv2',
        limit: '40',
        bounded: '1',
        extratags: '1',
        viewbox: box.map((n) => n.toFixed(4)).join(','),
      })
      try {
        const data = await fetchJSON(`https://nominatim.openstreetmap.org/search?${params}`, { signal, timeoutMs: 12000 })
        ok++
        for (const r of data) {
          const el = fromOsm({
            type: r.osm_type,
            id: r.osm_id,
            lat: +r.lat,
            lon: +r.lon,
            tags: { ...(r.extratags || {}), name: r.name, [r.category]: r.type },
          })
          // Keep only places inside the actual area (the box is generous for routes).
          if (el && pts.some((p) => haversine(p, el) * 1000 <= area.radius * 1.1)) out.push(el)
        }
      } catch (e) {
        if (signal?.aborted) throw e
      }
      await wait(1100)
    }
  }
  if (!ok) throw new Error('nominatim down')
  return out
}

// ---------- Wikipedia ----------

const BORING =
  /car park|parking|garage|bus |station|railway|metro|subway|tram|street|road|avenue|motorway|highway|district|neighbo|borough|quarter|suburb|municipality|village in|town in|city in|county|constituency|ward|electoral|school|university|college|hospital|company|airport|hotel|office|headquarters|bank|embassy|ministry|stadium|arena|cemetery|list of|settlement|locality|census|parish|building in|apartment|residential|former|demolished|event|battle|shooting|bombing|disaster/i

// Articles about people: "Scottish officer (c. 1695–1736)", "(born 1970)".
const PERSON = /\(c?\.? ?\d{3,4}\s*[–-]|\bborn\b|\b(politician|officer|actor|actress|writer|poet|artist|painter|footballer|player|singer|musician|architect|engineer|philosopher|scientist|bishop|king|queen|clan|family|band|novel|film|album|song)\b/i

async function wikipedia(area, signal) {
  let spots
  if (area.line) {
    spots = samplePoints(area.line, 8).map(([lat, lng]) => ({ lat, lng }))
  } else if (area.radius <= 2500) {
    spots = [area.center]
  } else {
    // Big circle: centre plus a ring of 6 smaller searches.
    const { lat, lng } = area.center
    const r = (area.radius * 0.55) / 1000
    spots = [area.center]
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 2 * Math.PI
      spots.push({
        lat: lat + (r / 111) * Math.cos(a),
        lng: lng + (r / (111 * Math.cos((lat * Math.PI) / 180))) * Math.sin(a),
      })
    }
  }
  const radius = Math.min(10000, area.line ? area.radius * 2 : spots.length > 1 ? area.radius * 0.5 : area.radius)

  const results = await Promise.allSettled(
    spots.map((s) => {
      const p = new URLSearchParams({
        action: 'query',
        generator: 'geosearch',
        ggscoord: `${s.lat.toFixed(5)}|${s.lng.toFixed(5)}`,
        ggsradius: String(Math.round(radius)),
        ggslimit: '50',
        prop: 'coordinates|description|pageimages|info',
        inprop: 'url',
        piprop: 'thumbnail',
        pithumbsize: '320',
        pilimit: '50',
        colimit: 'max',
        coprimary: 'primary',
        format: 'json',
        origin: '*',
      })
      return fetchJSON(`https://en.wikipedia.org/w/api.php?${p}`, { signal, timeoutMs: 12000 })
    }),
  )
  const out = new Map()
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    for (const pg of Object.values(r.value.query?.pages || {})) {
      const c = pg.coordinates?.[0]
      if (!c || out.has(pg.pageid)) continue
      const text = `${pg.title} ${pg.description || ''}`
      if (BORING.test(text) || PERSON.test(pg.description || '')) continue
      out.set(pg.pageid, {
        id: `wiki/${pg.pageid}`,
        lat: c.lat,
        lng: c.lon,
        name: pg.title,
        cat: classifyText(text),
        blurb: pg.description || '',
        famous: true,
        wiki: `en:${pg.title}`,
        thumb: pg.thumbnail?.source || null,
        url: pg.fullurl || null,
      })
    }
  }
  if (!out.size && results.every((r) => r.status === 'rejected')) throw new Error('wikipedia down')
  return [...out.values()]
}

// ---------- merge ----------

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function merge(osm, wiki) {
  const list = [...osm]
  for (const w of wiki) {
    const twin = list.find(
      (o) =>
        haversine(o, w) < 0.05 || (haversine(o, w) < 0.6 && norm(o.name) === norm(w.name)),
    )
    if (twin) {
      twin.thumb ||= w.thumb
      twin.wiki ||= w.wiki
      twin.famous = true
      twin.url ||= w.url
      if (!twin.blurb || twin.blurb.length < w.blurb.length) twin.blurb = w.blurb || twin.blurb
    } else {
      list.push(w)
    }
  }
  // Drop exact duplicates by name that are very close to each other.
  const seen = new Set()
  return list.filter((p) => {
    const k = `${norm(p.name)}@${p.lat.toFixed(2)},${p.lng.toFixed(2)}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
