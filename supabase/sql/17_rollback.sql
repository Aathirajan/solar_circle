-- Undo 17: puts back read access to the two objects the older files granted on purpose (00_dashboard_views).
-- The other grants were platform defaults that nothing used; they are not restored.
BEGIN;
GRANT SELECT ON public.pincode_stats, public.app_leads TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_member(uuid), public.has_org_role(uuid, text[]) TO anon;
COMMIT;
