/** Display name of a CRM record, from the opportunity it came from. Pure.
 * PostgREST returns an embedded parent as an object, but types it as an array. */
export type OppEmbed = { facility_lead_id: number | null; snapshot?: { enterprise_name?: string | null; pincode?: string | null } | null };
const one = (o: OppEmbed | OppEmbed[] | null | undefined): OppEmbed | null => (Array.isArray(o) ? o[0] ?? null : o ?? null);

export const facilityId = (o: OppEmbed | OppEmbed[] | null | undefined): number | null => one(o)?.facility_lead_id ?? null;
export function crmName(o: OppEmbed | OppEmbed[] | null | undefined, rowId: string): string {
  const e = one(o);
  return e?.snapshot?.enterprise_name?.trim() || (e?.facility_lead_id != null ? `Lead #${e.facility_lead_id}` : `Lead ${rowId.slice(0, 8)}`);
}
