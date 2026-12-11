const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;

/** Live satellite view of a roof. Google Maps Embed API (free, no usage cap) when a key is set; plain links otherwise. */
export default function Satellite({ lat, lng, title }: { lat: number; lng: number; title: string }) {
  const g = `https://www.google.com/maps/@${lat},${lng},120m/data=!3m1!1e3`;
  const b = `https://www.bing.com/maps?cp=${lat}~${lng}&lvl=18.5&style=a`;
  return (
    <div className="sat">
      {KEY ? (
        <iframe title={`Satellite view of ${title}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen
          src={`https://www.google.com/maps/embed/v1/view?key=${encodeURIComponent(KEY)}&center=${lat},${lng}&zoom=19&maptype=satellite`} />
      ) : (
        <div className="sat-empty"><p>Open the satellite view in <a href={g} target="_blank" rel="noopener noreferrer">Google Maps</a> or <a href={b} target="_blank" rel="noopener noreferrer">Bing aerial</a>.</p></div>
      )}
      <p className="note">Open the roof in <a href={g} target="_blank" rel="noopener noreferrer">Google Maps</a> or <a href={b} target="_blank" rel="noopener noreferrer">Bing aerial</a>. Live imagery; its capture date can differ from the dated record below.</p>
    </div>
  );
}
