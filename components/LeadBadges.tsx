import type { Lead } from '@/lib/data';
import { isOldImagery, num } from '@/lib/format';
export default function LeadBadges({ l }: { l: Lead }) {
  return (<>
    {l.mca_status === 'Active' && <span className="badge on">MCA active</span>}
    {l.google_match?.startsWith('found') && l.google_status !== 'CLOSED_PERMANENTLY' && <span className="badge on">Google listed</span>}
    {l.industrial_estate && <span className="badge on">In estate</span>}
    {l.satellite_grade === 'Prime' && <span className="badge prime">Satellite: prime roof</span>}
    {l.satellite_grade === 'Good' && <span className="badge on">Satellite: good roof</span>}
    {l.satellite_grade === 'Already solar' && <span className="badge warn">Has solar</span>}
    {l.satellite_grade === 'Not a target' && <span className="badge warn">Not a target</span>}
    {(l.paidup_lakh || 0) >= 100 && <span className="badge">Paid-up ₹{num((l.paidup_lakh || 0) / 100)} cr+</span>}
    {l.solar_imagery && <span className={`badge${isOldImagery(l.solar_imagery) ? ' warn' : ''}`}>Imagery {l.solar_imagery}{isOldImagery(l.solar_imagery) ? ', recheck' : ''}</span>}
    {(l.roof_shared_by || 0) > 1 && <span className="badge">Shared roof</span>}
  </>);
}
