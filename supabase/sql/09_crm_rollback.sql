-- ============================================================================
-- 09_crm_rollback.sql — MANUAL-ONLY rollback for 09_crm_foundation.sql.
--
-- NEVER executed automatically. Never referenced by any migration runner.
-- Run ONLY by explicit human approval, ONLY against the Preview project
-- (sdqviulivyswrasldkgs), and ONLY after confirming no production data
-- depends on these tables.
--
-- WHAT THIS DOES (destructive — read fully before running):
--  - Drops the 5 RLS policies created by migration 09.
--  - Drops the 3 conversion/merge RPCs created by migration 09.
--  - Drops the 5 CRM tables in reverse dependency order.
-- Untracked side effects: audit_log rows written by app code that reference
-- CRM ids remain (they are plain text targets, not foreign keys) — this is
-- intentional, audit history must survive a schema rollback.
-- WHAT THIS DOES NOT TOUCH: shared corpus tables, tenant org tables from
-- migration 08 (organizations, members, subscriptions, reservation_requests,
-- audit_log), functions, policies, or grants created by any other migration.
-- ============================================================================

BEGIN;

-- Policies first (depend on nothing else once listed here explicitly).
DROP POLICY IF EXISTS contacts_member_read ON public.contacts;
DROP POLICY IF EXISTS opportunities_member_read ON public.opportunities;
DROP POLICY IF EXISTS crm_leads_member_read ON public.crm_leads;
DROP POLICY IF EXISTS crm_activities_member_read ON public.crm_activities;
DROP POLICY IF EXISTS projects_member_read ON public.projects;

-- Functions next (exact signatures as created by migration 09).
DROP FUNCTION IF EXISTS public.crm_convert_opportunity(uuid, uuid, uuid, uuid, text);
DROP FUNCTION IF EXISTS public.crm_convert_lead_to_project(uuid, uuid, text, boolean, numeric, numeric, date);
DROP FUNCTION IF EXISTS public.crm_merge_contacts(uuid, uuid, uuid);

-- Tables last, reverse dependency order: activities and projects reference
-- leads and opportunities; leads reference contacts and opportunities.
DROP TABLE IF EXISTS public.crm_activities;
DROP TABLE IF EXISTS public.projects;
DROP TABLE IF EXISTS public.crm_leads;
DROP TABLE IF EXISTS public.opportunities;
DROP TABLE IF EXISTS public.contacts;

COMMIT;
