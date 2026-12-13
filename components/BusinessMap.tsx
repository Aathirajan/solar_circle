const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;

/** Where the business is, for leads with no matched roof. Pins the Google listing when there is one.
 * Otherwise shows the pincode area only: searching the raw address makes Google pin unrelated businesses. */
export default function BusinessMap({ placeId, possible, pincode, title, mapsUrl }: { placeId: string | null; possible?: boolean; pincode: string; title: string; mapsUrl?: string }) {
  const area = `${pincode}, India`;
  const href = (placeId && mapsUrl) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(area)}`;
  const note = !placeId ? `Showing the ${pincode} pincode area. The exact location of this business is not known.`
    : possible ? 'Location of a possible Google listing for this business; confirm the name before visiting.'
      : 'Location of the Google listing matched to this business.';
  return (
    <div className="sat">
      {KEY && <iframe title={placeId ? `Map of ${title}` : `Map of pincode ${pincode}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen
        src={`https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(KEY)}&q=${encodeURIComponent(placeId ? `place_id:${placeId}` : area)}${placeId ? '&zoom=18&maptype=satellite' : ''}`} />}
      <p className="note">{note} <a href={href} target="_blank" rel="noopener noreferrer">Open in Google Maps</a></p>
    </div>
  );
}
