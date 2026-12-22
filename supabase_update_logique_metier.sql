-- ============================================================================
-- EduPay Scolarité (PayKal) — Mise à jour idempotente de la logique métier
-- + Import massif Excel/CSV & Réinscription annuelle avec dépôt de bulletin
-- À exécuter dans Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Colonnes de réinscription sur public.eleves (idempotent)
ALTER TABLE public.eleves
    ADD COLUMN IF NOT EXISTS classe_precedente text;

ALTER TABLE public.eleves
    ADD COLUMN IF NOT EXISTS statut_fin_annee text;

ALTER TABLE public.eleves
    ADD COLUMN IF NOT EXISTS statut_reinscription text NOT NULL DEFAULT 'REINSCRIT';

ALTER TABLE public.eleves
    ADD COLUMN IF NOT EXISTS moyenne_annuelle numeric(5,2);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'eleves_statut_fin_annee_check'
          AND conrelid = 'public.eleves'::regclass
    ) THEN
        ALTER TABLE public.eleves
            ADD CONSTRAINT eleves_statut_fin_annee_check
            CHECK (statut_fin_annee IS NULL OR statut_fin_annee IN ('PASSANT', 'REDOUBLANT'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'eleves_statut_reinscription_check'
          AND conrelid = 'public.eleves'::regclass
    ) THEN
        ALTER TABLE public.eleves
            ADD CONSTRAINT eleves_statut_reinscription_check
            CHECK (statut_reinscription IN ('EN_ATTENTE_REINSCRIPTION', 'REINSCRIT'));
    END IF;
END $$;

-- 2. Colonnes dédiées au parcours "Ancien Élève" & lien eleve_id sur public.demandes_admission
ALTER TABLE public.demandes_admission
    ADD COLUMN IF NOT EXISTS eleve_id uuid REFERENCES public.eleves(id) ON DELETE SET NULL;

ALTER TABLE public.demandes_admission
    ADD COLUMN IF NOT EXISTS type_demande text NOT NULL DEFAULT 'NOUVEAU';

ALTER TABLE public.demandes_admission
    ADD COLUMN IF NOT EXISTS classe_anterieure text;

CREATE INDEX IF NOT EXISTS idx_demandes_eleve_id ON public.demandes_admission (eleve_id);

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

-- 3. Politiques RLS sur public.messages (notification automatique parent lors de la validation/refus)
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

-- 4. Politiques RLS sur le bucket privé Storage `documents` (dépôt bulletin parent & lecture admin)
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

-- 5. Rechargement immédiat du cache de schéma PostgREST
NOTIFY pgrst, 'reload schema';
