import { useEffect, useState } from 'react'
import { fetchJSON } from './http.js'
import { DAY, cached } from '../lib/persist.js'

// Photo + short summary for a place, from Wikipedia (CORS-enabled, no key).
// Places that came with a Wikipedia link use it directly; others (most OSM
// places, typed-in stops) are matched to a nearby article with a similar name.
const cache = new Map()

export function getDetails(wiki) {
  if (!wiki) return Promise.resolve(null)
  if (!cache.has(wiki)) {
    const [lang, ...rest] = wiki.split(':')
    const title = encodeURIComponent(rest.join(':').replace(/ /g, '_'))
    const p = cached(
      'wiki',
      wiki,
      30 * DAY,
      () =>
        fetchJSON(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${title}`, { timeoutMs: 10000 }).then((d) =>
          d.type === 'disambiguation'
            ? null
            : { extract: (d.extract || '').slice(0, 600), image: d.thumbnail?.source || null, url: d.content_urls?.desktop?.page || null },
        ),
      { max: 250 },
    ).catch(() => null)
    cache.set(wiki, p)
  }
  return cache.get(wiki)
}

const norm = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|,.*$/g, '')
    .replace(/\b(the|of|and)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Find a Wikipedia article within ~400 m whose title matches the place's name. */
export function findWiki(place) {
  if (!place?.name || place.name === '…' || place.lat == null) return Promise.resolve(null)
  const key = `geo:${place.lat.toFixed(4)},${place.lng.toFixed(4)},${place.name}`
  if (!cache.has(key)) {
    const params = new URLSearchParams({
      action: 'query',
      list: 'geosearch',
      gscoord: `${place.lat}|${place.lng}`,
      gsradius: '400',
      gslimit: '50',
      format: 'json',
      origin: '*',
    })
    const want = norm(place.name)
    const p = !want
      ? Promise.resolve(null)
      : cached(
          'wikigeo',
          key,
          30 * DAY,
          () =>
            fetchJSON(`https://en.wikipedia.org/w/api.php?${params}`, { timeoutMs: 10000 }).then((d) => {
            const pages = d.query?.geosearch || []
            const hit =
              pages.find((g) => norm(g.title) === want) ||
              pages.find((g) => {
                const t = norm(g.title)
                return t.length > 3 && want.length > 3 && (t.includes(want) || want.includes(t))
              })
            return hit ? `en:${hit.title}` : null
            }),
          { max: 250 },
        ).catch(() => null)
    cache.set(key, p)
  }
  return cache.get(key)
}

/** Wikipedia details for any place, linked or not. */
export async function getPlaceDetails(place) {
  const wiki = place?.wiki || (await findWiki(place))
  return getDetails(wiki)
}

/**
 * Details for a suggestion or stop. Falls back to what we already know
 * (thumbnail + one-line description) while loading or when there's no article.
 */
export function useDetails(place) {
  const [state, setState] = useState({ key: null, data: null })
  const key = place ? place.wiki || `${place.name}@${place.lat},${place.lng}` : null
  useEffect(() => {
    if (!key) return
    let live = true
    getPlaceDetails(place).then((data) => live && setState({ key, data }))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const data = state.key === key ? state.data : null
  return {
    loading: Boolean(key) && state.key !== key,
    image: data?.image || place?.thumb || null,
    text: data?.extract || place?.blurb || '',
    url: data?.url || place?.url || null,
  }
}
