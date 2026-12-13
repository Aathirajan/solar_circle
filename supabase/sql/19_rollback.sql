-- Undo 19. Deletes every saved call result, bill and site detail: export first if they matter.
BEGIN;
DROP FUNCTION IF EXISTS public.crm_log_call(uuid, uuid, uuid, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.crm_set_solar(uuid, uuid, uuid, jsonb);
DROP TABLE IF EXISTS public.crm_solar;
ALTER TABLE public.crm_activities DROP COLUMN IF EXISTS outcome;
COMMIT;
