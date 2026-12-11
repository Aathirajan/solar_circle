export const inr = (n?: number | null) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const num = (n?: number | null) => Math.round(Number(n) || 0).toLocaleString('en-IN');
/** MWp number without unit. Values under 0.1 MWp read "<0.1" so a small pincode never shows as 0. */
export const mwp = (kwp?: number | null) => { const k = Number(kwp) || 0; return k > 0 && k < 100 ? '<0.1' : (k / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 }); };
export const gwh = (kwh?: number | null) => ((Number(kwh) || 0) / 1e6).toLocaleString('en-IN', { maximumFractionDigits: 1 });
/** Tier colours: four distinct hues (metal names), each ≥4.5:1 against the brand green #0A3B2A used as badge text. */
export const TIER_COLOR: Record<string, string> = { Platinum: '#B8E62E', Gold: '#F2B705', Silver: '#A9C1D1', Bronze: '#D9925F' };
export const GRADE_COLOR: Record<string, string> = { Prime: '#8DBA12', Good: '#1E6B47', 'Already solar': '#b42318', 'Not a target': '#9AAEA3', Recheck: '#9a5b00' };
export const isOldImagery = (d?: string | null) => !!d && d < '2024';
