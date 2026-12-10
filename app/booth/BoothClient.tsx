'use client';
import { useRef, useState } from 'react';
import { num, isOldImagery } from '@/lib/format';
import BrandIcon from '@/components/BrandIcon';
import PincodeQr from '@/components/PincodeQr';
import { pincodeError, replaceCard, swapArgs, validateEpc, type EpcErrors, type TrialCard } from '@/lib/booth-pure';
import { createTrialShareAction, previewTrialAction, swapTrialLeadAction } from './actions';

type Preview = { pincode: string; corporation: string | null; verifiedLeads: number | null; substituteNote: string | null; poolSize: number };
type Sent = { shareUrl: string; waUrl: string; expiresAt: string; opened: boolean };

const fieldStyle = { display: 'grid', gap: 4 } as const; // label above control, error below

function LeadCard({ c, onSwap, busy, swapMsg, locked }: { c: TrialCard; onSwap: () => void; busy: boolean; swapMsg?: string; locked: boolean }) {
  return (
    <section className="card">
      <div className="card-h">
        <b>{c.name || 'Name not on Udyam'}</b>
        {c.address && <span className="note">{c.address}</span>}
      </div>
      <div>
        <span className="badge on">{c.grade}</span>
        <span className={`badge${c.nearby ? ' warn' : ''}`}>{c.nearby ? `Nearby pincode ${c.pincode}` : `Pincode ${c.pincode}`}</span>
        {c.satelliteGrade && <span className={`badge${c.satelliteGrade === 'Prime' ? ' prime' : ''}`}>Satellite: {c.satelliteGrade}</span>}
        {c.solarImagery && <span className={`badge${isOldImagery(c.solarImagery) ? ' warn' : ''}`}>Imagery {c.solarImagery}</span>}
      </div>
      <dl className="kv" style={{ margin: 0 }}>
        {c.activity && <><dt>Activity</dt><dd>{c.activity}</dd></>}
        {c.roofSqft != null && <><dt>Roof</dt><dd>{num(c.roofSqft)} sq ft</dd></>}
        {c.planningKwp != null && <><dt>Planning <span className="tag est">Est</span></dt><dd>{num(c.planningKwp)} kWp</dd></>}
        {c.solarMaxKwp != null && <><dt>Google Solar max <span className="tag est">Est</span></dt><dd>{num(c.solarMaxKwp)} kWp</dd></>}
        {c.kwhYear != null && <><dt>Energy <span className="tag est">Est</span></dt><dd>{num(c.kwhYear)} kWh/yr</dd></>}
      </dl>
      {!locked && <button type="button" className="btn small" onClick={onSwap} disabled={busy} style={{ justifySelf: 'start' }}>{busy ? 'Finding…' : 'Replace this lead'}</button>}
      {swapMsg && <p className="note" role="status" style={{ margin: 0 }}>{swapMsg}</p>}
    </section>
  );
}

export default function BoothClient() {
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [cards, setCards] = useState<TrialCard[]>([]);
  const seen = useRef<Set<number>>(new Set());
  const [swapping, setSwapping] = useState<number | null>(null);
  const [swapMsg, setSwapMsg] = useState<Record<number, string>>({});

  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [contactName, setContactName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<EpcErrors>({});
  const [shareErr, setShareErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendLock = useRef(false);
  const [sent, setSent] = useState<Sent | null>(null);

  function resetAll() {
    setPreview(null); setCards([]); seen.current = new Set(); setSwapMsg({}); setLoadErr(null);
    setPhone(''); setCompany(''); setContactName(''); setFieldErrors({}); setShareErr(null); setSent(null);
    sendLock.current = false; setPin(''); setPinErr(null);
  }

  async function loadPreview(e: React.FormEvent) {
    e.preventDefault();
    const p = pin.trim();
    const bad = pincodeError(p);
    setPinErr(bad);
    if (bad || loading) return;
    setLoading(true); setLoadErr(null); setSwapMsg({}); setShareErr(null); setSent(null); sendLock.current = false;
    try {
      const r = await previewTrialAction(p);
      if (!r.ok) { setPreview(null); setCards([]); setLoadErr(r.error); return; }
      setPreview({ pincode: r.pincode, corporation: r.corporation, verifiedLeads: r.verifiedLeads, substituteNote: r.substituteNote, poolSize: r.poolSize });
      setCards(r.cards);
      seen.current = new Set(r.cards.map((c) => c.leadId)); // a new preview session starts here
    } catch {
      setLoadErr('Could not reach the server. Check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  async function swap(index: number) {
    if (!preview || swapping != null || sent) return;
    const args = swapArgs(cards, index, seen.current);
    setSwapping(index); setSwapMsg((m) => ({ ...m, [index]: '' }));
    try {
      const r = await swapTrialLeadAction(preview.pincode, args.keepIds, args.dropId, args.seenIds);
      if (!r.ok) { setSwapMsg((m) => ({ ...m, [index]: r.error })); return; }
      if (!r.card) { setSwapMsg((m) => ({ ...m, [index]: 'No other eligible lead is available for this pincode. Keep this one, or send fewer.' })); return; }
      const next = replaceCard(cards, index, r.card);
      if (next === cards) { setSwapMsg((m) => ({ ...m, [index]: 'That replacement is already on screen; try again.' })); return; }
      seen.current.add(r.card.leadId);
      seen.current.add(args.dropId);
      setCards(next);
      setPreview({ ...preview, substituteNote: r.substituteNote });
    } catch {
      setSwapMsg((m) => ({ ...m, [index]: 'Could not reach the server. Try again.' }));
    } finally {
      setSwapping(null);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!preview || !cards.length || sendLock.current || sent) return;
    const v = validateEpc({ phone, company, contactName });
    setFieldErrors(v.ok ? {} : v.errors);
    if (!v.ok) return;
    sendLock.current = true; setSending(true); setShareErr(null);
    // Open the tab synchronously inside the click, so popup blockers allow it;
    // it is pointed at WhatsApp once the server has created the share.
    const tab = window.open('', '_blank');
    try {
      const r = await createTrialShareAction({ pincode: preview.pincode, leadIds: cards.map((c) => c.leadId), phone, company, contactName });
      if (!r.ok) {
        tab?.close();
        setShareErr(r.error);
        if (r.fieldErrors) setFieldErrors(r.fieldErrors);
        sendLock.current = false;
        return;
      }
      let opened = false;
      if (tab && !tab.closed) { tab.location.href = r.waUrl; opened = true; }
      setSent({ shareUrl: r.shareUrl, waUrl: r.waUrl, expiresAt: r.expiresAt, opened });
    } catch {
      tab?.close();
      setShareErr('Could not reach the server. Nothing was shared; try again.');
      sendLock.current = false;
    } finally {
      setSending(false);
    }
  }

  const fewer = preview && cards.length < 3;
  const step = sent ? 4 : preview && cards.length ? 2 : 1;
  const STEPS = ['Pincode', 'Review leads', 'EPC details', 'Sent'];

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <ol className="steps" aria-label="Booth steps">
        {STEPS.map((label, i) => {
          const n = i + 1; const cur = n === step || (step === 2 && n === 3);
          return <li key={label} className={n < step ? 'done' : undefined} aria-current={cur ? 'step' : undefined}><span className="n">{n < step ? <BrandIcon name="check" size={12} /> : n}</span>{label}</li>;
        })}
      </ol>
      <form onSubmit={loadPreview} className="panel" style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }} noValidate aria-label="Pincode">
        <div style={fieldStyle}>
          <label htmlFor="bpin">EPC working pincode</label>
          <input id="bpin" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
            pattern="\d{6}" maxLength={6} autoComplete="off" placeholder="641021" aria-invalid={!!pinErr} aria-describedby={pinErr ? 'bpin-err' : undefined}
            style={{ fontSize: 20, width: '8em', letterSpacing: '.08em', fontVariantNumeric: 'tabular-nums', minHeight: 44 }} disabled={loading || (!!sent && !!preview)} />
        </div>
        <button className="btn primary" disabled={loading || (!!sent && !!preview)}>{loading ? 'Loading…' : 'Show leads'}</button>
        {(preview || sent) && <button type="button" className="btn" onClick={resetAll}>Next EPC</button>}
        {pinErr && <p id="bpin-err" className="err" role="alert" style={{ flexBasis: '100%', margin: 0 }}>{pinErr}</p>}
      </form>

      {loadErr && <p className="err" role="alert">{loadErr}</p>}

      {preview && (
        <section>
          <h2 style={{ marginBottom: 4 }}>{preview.pincode}{preview.corporation ? ` · ${preview.corporation}` : ''}</h2>
          {preview.verifiedLeads != null && <p className="note" style={{ margin: '0 0 12px' }}>{num(preview.verifiedLeads)} verified leads in this pincode.</p>}
          <PincodeQr pincode={preview.pincode} />
          {cards.length === 0 ? (
            <p className="err" role="status">No eligible leads are available for {preview.pincode} or its nearby pincodes (or they were all shared already). Try another pincode.</p>
          ) : (<>
            {fewer && <p className="note" role="status">Only {cards.length} eligible lead{cards.length === 1 ? ' is' : 's are'} available, so this trial will contain {cards.length}, not 3.</p>}
            {preview.substituteNote && <p className="msg" role="status">{preview.substituteNote}</p>}
            <div className="cards" style={{ marginTop: 12 }}>
              {cards.map((c, i) => <LeadCard key={c.leadId} c={c} onSwap={() => swap(i)} busy={swapping === i} swapMsg={swapMsg[i]} locked={!!sent || (swapping != null && swapping !== i)} />)}
            </div>
          </>)}
        </section>
      )}

      {preview && cards.length > 0 && !sent && (
        <form onSubmit={send} className="panel stack" noValidate style={{ maxWidth: 560 }}>
          <h2>EPC details</h2>
          <div style={fieldStyle}>
            <label htmlFor="bphone">WhatsApp number</label>
            <input id="bphone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" placeholder="98400 12345"
              aria-invalid={!!fieldErrors.phone} aria-describedby={fieldErrors.phone ? 'bphone-err' : undefined} disabled={sending} />
            {fieldErrors.phone && <span id="bphone-err" className="err">{fieldErrors.phone}</span>}
          </div>
          <div style={fieldStyle}>
            <label htmlFor="bcompany">Company</label>
            <input id="bcompany" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={200} autoComplete="off"
              aria-invalid={!!fieldErrors.company} aria-describedby={fieldErrors.company ? 'bcompany-err' : undefined} disabled={sending} />
            {fieldErrors.company && <span id="bcompany-err" className="err">{fieldErrors.company}</span>}
          </div>
          <div style={fieldStyle}>
            <label htmlFor="bcontact">Contact name</label>
            <input id="bcontact" value={contactName} onChange={(e) => setContactName(e.target.value)} maxLength={200} autoComplete="off"
              aria-invalid={!!fieldErrors.contactName} aria-describedby={fieldErrors.contactName ? 'bcontact-err' : undefined} disabled={sending} />
            {fieldErrors.contactName && <span id="bcontact-err" className="err">{fieldErrors.contactName}</span>}
          </div>
          {shareErr && <p className="err" role="alert">{shareErr}</p>}
          <button className="btn primary" disabled={sending || swapping != null} style={{ justifySelf: 'start' }}>
            {sending ? 'Creating link…' : `Send ${cards.length} lead${cards.length === 1 ? '' : 's'} on WhatsApp`}
          </button>
          <p className="note">This opens WhatsApp with the message ready. You press send in WhatsApp; nothing is sent automatically.</p>
        </form>
      )}

      {sent && (
        <section className="panel stack" style={{ maxWidth: 560 }} role="status">
          <h2>Trial link created</h2>
          <p>{sent.opened ? 'WhatsApp opened in a new tab with the message ready. Press send there.' : 'Your browser blocked the new tab. Open WhatsApp with the button below.'}</p>
          <a className="btn primary" href={sent.waUrl} target="_blank" rel="noopener noreferrer" style={{ justifySelf: 'start' }}>Open WhatsApp</a>
          <p className="note">Trial link (valid until {new Date(sent.expiresAt).toLocaleDateString('en-IN')}): <a href={sent.shareUrl} target="_blank" rel="noopener noreferrer">{sent.shareUrl}</a></p>
        </section>
      )}
    </div>
  );
}
