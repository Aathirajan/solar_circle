import type { SampleLead } from '@/lib/data';
import { num } from '@/lib/format';
import { areaTitle, footprintPath } from '@/lib/territory';
import BrandIcon from '../BrandIcon';

/** One real lead, masked server-side (see sampleLead in lib/data). Drawn from the stored footprint, no third-party imagery. */
export default function SampleLeadCard({ l }: { l: SampleLead }) {
  const d = l.footprint ? footprintPath(l.footprint) : null;
  const checks = [
    l.mcaActive && 'Udyam and MCA registers: verified, active',
    l.googleOpen && 'Open on Google Maps',
    l.noPanels && `No panels visible on imagery${l.imagery ? ` (${l.imagery})` : ''}`,
  ].filter(Boolean) as string[];
  return (
    <article className="leadsample" aria-label="Sample lead">
      <figure className="ls-roof">
        <svg viewBox="0 0 100 100" role="img" aria-label="Detected roof outline of this lead">
          <defs><pattern id="ls-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth=".4" /></pattern></defs>
          <rect width="100" height="100" fill="url(#ls-grid)" />
          {d && <path d={d} className="ls-fp" fillRule="evenodd" />}
        </svg>
        <figcaption>Roof outline: Google Open Buildings (CC BY 4.0)</figcaption>
      </figure>
      <div className="ls-body">
        <header>
          <p className="ls-name"><span>{l.nameShown}</span><span className="ls-blur" aria-hidden="true">{l.nameHidden}</span><span className="sr-only">Company name hidden</span></p>
          <p className="ls-area">{areaTitle(l.postOffices, l.corporation)} · <span className="num">{l.pincode}</span></p>
        </header>
        <dl className="ls-figs">
          {l.roofM2 != null && <div><dt>Roof area <span className="tag meas">Meas</span></dt><dd className="num">{num(l.roofM2)} m²</dd></div>}
          {l.kwp != null && <div><dt>Planning capacity <span className="tag est">Est</span></dt><dd className="num">{num(l.kwp)} kWp</dd></div>}
          {l.kwhYear != null && <div><dt>Yearly energy <span className="tag est">Est</span></dt><dd className="num">{num(l.kwhYear)} kWh</dd></div>}
        </dl>
        <ul className="ls-checks">{checks.map((c) => <li key={c}><BrandIcon name="check" size={16} />{c}</li>)}</ul>
        <p className="ls-lock"><BrandIcon name="lock" size={16} /><span><b>Full company name, address and map pin</b><br />Unlocked when you claim this pincode</span></p>
      </div>
    </article>
  );
}
