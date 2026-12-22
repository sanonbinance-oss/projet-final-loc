-- ============================================================================
-- EduPay Scolarité (PayKal) — Mise à jour idempotente de la logique métier
-- À exécuter dans Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Colonnes dédiées au parcours "Ancien Élève" (Dépôt du bulletin & réinscription)
ALTER TABLE public.demandes_admission
    ADD COLUMN IF NOT EXISTS type_demande text NOT NULL DEFAULT 'NOUVEAU';

ALTER TABLE public.demandes_admission
    ADD COLUMN IF NOT EXISTS classe_anterieure text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'demandes_admission_type_demande_check'
          AND conrelid = 'public.demandes_admission'::regclass
    ) THEN
        ALTER TABLE public.demandes_admission
            ADD CONSTRAINT demandes_admission_type_demande_check
            CHECK (type_demande IN ('NOUVEAU', 'ANCIEN_ELEVE'));
    END IF;
END $$;

UPDATE public.demandes_admission
SET type_demande = 'ANCIEN_ELEVE'
WHERE est_nouvel_eleve = false AND type_demande = 'NOUVEAU';

-- 2. Politiques RLS sur public.messages (notification automatique parent lors de la validation/refus)
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select_owner_or_admin" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_owner_or_admin" ON public.messages;
DROP POLICY IF EXISTS "messages_update_owner_or_admin" ON public.messages;

CREATE POLICY "messages_select_owner_or_admin" ON public.messages
    FOR SELECT TO authenticated
    USING (parent_id = auth.uid() OR public.is_active_admin());

CREATE POLICY "messages_insert_owner_or_admin" ON public.messages
    FOR INSERT TO authenticated
    WITH CHECK ((parent_id = auth.uid() AND expediteur = 'PARENT') OR public.is_active_admin());

CREATE POLICY "messages_update_owner_or_admin" ON public.messages
    FOR UPDATE TO authenticated
    USING (parent_id = auth.uid() OR public.is_active_admin())
    WITH CHECK (parent_id = auth.uid() OR public.is_active_admin());

-- 3. Politiques RLS sur le bucket privé Storage `documents` (dépôt bulletin parent & lecture admin)
INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "documents_upload_authenticated" ON storage.objects;
DROP POLICY IF EXISTS "documents_read_owner_or_admin" ON storage.objects;

CREATE POLICY "documents_upload_authenticated" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'documents'
        AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_active_admin())
    );

CREATE POLICY "documents_read_owner_or_admin" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'documents'
        AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_active_admin())
    );

-- 4. Rechargement immédiat du cache de schéma PostgREST
NOTIFY pgrst, 'reload schema';
