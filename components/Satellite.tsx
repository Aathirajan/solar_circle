const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;

/** Live satellite view of a roof. Google Maps Embed API (free, no usage cap) when a key is set; plain links otherwise. */
export default function Satellite({ lat, lng, title, assessedOn }: { lat: number; lng: number; title: string; assessedOn?: string | null }) {
  const g = `https://www.google.com/maps/@${lat},${lng},120m/data=!3m1!1e3`;
  const b = `https://www.bing.com/maps?cp=${lat}~${lng}&lvl=18.5&style=a`;
  const ym = /^(\d{4})-(\d{2})/.exec(assessedOn ?? '');
  const month = ym ? new Date(Date.UTC(+ym[1], +ym[2] - 1, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : null;
  return (
    <div className="sat">
      {KEY ? (
        <iframe title={`Satellite view of ${title}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen
          src={`https://www.google.com/maps/embed/v1/view?key=${encodeURIComponent(KEY)}&center=${lat},${lng}&zoom=19&maptype=satellite`} />
      ) : (
        <div className="sat-empty"><p>Open the satellite view in <a href={g} target="_blank" rel="noopener noreferrer">Google Maps</a> or <a href={b} target="_blank" rel="noopener noreferrer">Bing aerial</a>.</p></div>
      )}
      <p className="note">Open the roof in <a href={g} target="_blank" rel="noopener noreferrer">Google Maps</a> or <a href={b} target="_blank" rel="noopener noreferrer">Bing aerial</a>. {month ? `Google’s solar assessment of this roof used a photo from ${month}; the map photo may be from a different date. ` : 'Google does not give a photo date for this roof. '}Recent changes may not show.</p>
    </div>
  );
}
