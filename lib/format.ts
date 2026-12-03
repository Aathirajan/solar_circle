export const inr = (n?: number | null) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
export const num = (n?: number | null) => Math.round(Number(n) || 0).toLocaleString('en-IN');
export const mwp = (kwp?: number | null) => ((Number(kwp) || 0) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 });
export const gwh = (kwh?: number | null) => ((Number(kwh) || 0) / 1e6).toLocaleString('en-IN', { maximumFractionDigits: 1 });
export const TIER_COLOR: Record<string, string> = { Platinum: '#ffc914', Gold: '#1747d1', Silver: '#8ea4e8', Bronze: '#c4c9d4' };
export const GRADE_COLOR: Record<string, string> = { Prime: '#ffc914', Good: '#1f9d5a', 'Already solar': '#b42318', 'Not a target': '#8a8f99', Recheck: '#e0702a' };
export const isOldImagery = (d?: string | null) => !!d && d < '2024';
