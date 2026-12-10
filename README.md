# Wander

A spontaneous trip planner. Pick where you start, when you leave and when you need to be done; Wander suggests places along the way, fits them into your time, and draws the route and a timeline.

Built for people who don't know much about an area beforehand and want to be surprised.

## Features

- **Text-first places**: type a start, destination or stop, or tap the map. Destination is optional: one way, loop back, or a surprise destination.
- **Times, not durations**: set *Leave at* and *Arrive by*; the plan fits the window and warns when it runs late.
- **Surprise me**: fills the day with a varied mix of nearby places. Pin stops to keep them when re-rolling.
- **Ideas nearby**: browse suggestions with photos and summaries, sorted by picks or least detour.
- **Meals**: add breakfast, lunch or dinner; a nearby place to eat is slotted in where you'll be at that time.
- **Reachability check**: warns when the destination is too far for your time window, with one-tap fixes (later arrival or a faster mode).
- **Make it fit**: one tap trims visit times or drops stops when the trip runs late (meals and pinned stops stay).
- **Opening hours**: each stop is checked against your arrival time on the chosen day; closed places are left out of ideas.
- **Weather-aware**: pick a day and see the forecast; rain puts indoor ideas first, Surprise me keeps outdoor stops out of the rain and times a viewpoint for sunset.
- **Pace**: Chill (fewer, longer stops), Balanced or Packed (more, shorter stops) steers Surprise me.
- **Food preferences**: diet (vegetarian, vegan, gluten-free), kind of place, cuisine and your own mealtimes; meals pick open places that match, and say so when nothing nearby does.
- **Resilient data**: falls back to Nominatim when Overpass is down, and caches ideas, routes, photos and weather in the browser (used stale if a service fails).
- **Now mode**: start from the current time; a live card shows where you should be, what's next, directions, and a one-tap check-in that re-plans the rest of the day.
- **Add to calendar**: download an .ics file with each stop as an event.
- **Drag to reorder**, optimise the order, adjust time at each stop, undo removals.
- **Open in Google or Apple Maps**: any place, or the whole route.
- **Drive, bike or walk**: routes, search radius and suggestions adapt to the mode.
- Saved in the browser and shareable by link. Light and dark mode. On phones the panel is a bottom sheet with Plan / Ideas tabs that gives itself more room as you scroll.

## Data (all free, no API keys)

| Purpose | Service |
| --- | --- |
| Map tiles | OpenStreetMap |
| Search | Photon (komoot), Nominatim fallback |
| Routing (car, bike and foot) | OSRM via routing.openstreetmap.de |
| Places | Overpass API (Nominatim fallback) and Wikipedia geosearch |
| Photos and summaries | Wikipedia REST API |
| Opening hours | OpenStreetMap API (by element id) |
| Weather | Open-Meteo |

### Rate limits and service health

These services are free and shared, so Wander is careful with them:

- Nominatim requests are queued app-wide to one per second, as its usage policy asks.
- A service that answers "too many requests" (429, or a 403 ban) is paused for its `Retry-After` time (60 s if none), and Wander uses fallbacks and saved results meanwhile.
- Results are cached in the browser, so reopening a trip makes few or no requests.

To see whether rate limiting is a problem:

- **In the app**: the pulse icon in the header opens *Service status*: requests, failures, rate-limit answers, response times and peak request rates per service over the last 10 minutes, compared with each service's published limit. The icon gets a dot when something needs attention.
- **From a terminal**: `npm run check:services` sends one small request to each service (about 15 in total) and reports status, response time, any rate-limit headers, and free Overpass query slots. It exits with code 2 if a service refused or limited the check.

## Run it

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
npm test         # unit tests (Vitest)
npm run check:services   # live check of the free services
```

React 19, Vite, Leaflet / react-leaflet, dnd-kit, Phosphor icons.
