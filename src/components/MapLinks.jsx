import { ArrowSquareOut } from '@phosphor-icons/react'
import { applePlaceUrl, googlePlaceUrl } from '../lib/links.js'

/** Google Maps / Apple Maps (and optionally Wikipedia) links for a place. */
export default function MapLinks({ place, wikiUrl }) {
  return (
    <span className="map-links">
      {wikiUrl && (
        <a href={wikiUrl} target="_blank" rel="noreferrer">
          Wikipedia <ArrowSquareOut size={12} />
        </a>
      )}
      <a href={googlePlaceUrl(place)} target="_blank" rel="noreferrer">
        Google Maps <ArrowSquareOut size={12} />
      </a>
      <a href={applePlaceUrl(place)} target="_blank" rel="noreferrer">
        Apple Maps <ArrowSquareOut size={12} />
      </a>
    </span>
  )
}
