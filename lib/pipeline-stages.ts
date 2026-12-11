/**
 * Pipeline stage order and labels. Pure constants, zero imports — safe for
 * any consumer. The privileged worker trigger lives in lib/pipeline.ts and
 * must never be imported (even transitively) from client components.
 */
export const STAGE_ORDER = ['udyam', 'grade', 'registry', 'estate', 'prelim', 'places', 'roofs', 'solar', 'finalize', 'apollo', 'stats', 'done'];
export const STAGE_LABEL: Record<string, string> = { udyam: 'Fetching Udyam registrations', grade: 'Grading manufacturers', registry: 'Company register check',
  estate: 'Estate match', prelim: 'Pre-grading', places: 'Google Maps checks', roofs: 'Roof matching', solar: 'Google Solar', finalize: 'Final grades', apollo: 'Apollo company contacts',
  stats: 'Updating pincode summary', done: 'Done' };
