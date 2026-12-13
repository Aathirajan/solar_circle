-- Rolls back 16. DESTROYS saved brand kits and proposals.
BEGIN;
DROP TABLE IF EXISTS public.proposals, public.brand_kits;
DROP FUNCTION IF EXISTS public.crm_set_deal(uuid, uuid, uuid, numeric, date);
DROP FUNCTION IF EXISTS public.crm_complete_activity(uuid, uuid, uuid);
COMMIT;
