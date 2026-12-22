-- ============================================================================
-- MIGRATION PRODUCTION SUPABASE (100% GRATUIT & SÉCURISÉ) — EDUPAY SCOLARITÉ
-- Script IDEMPOTENT : peut être exécuté après supabase_fedapay_schema.sql
-- À exécuter dans : Supabase Dashboard > SQL Editor > New Query > Run
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. PROFILS DU PERSONNEL (Administrateurs / Secrétaires / Caissiers)
--    Liés directement à Supabase Auth (auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nom_complet text NOT NULL,
    email text UNIQUE NOT NULL,
    role text NOT NULL DEFAULT 'SECRETAIRE' CHECK (role IN ('DIRECTEUR', 'SECRETAIRE', 'CAISSIER')),
    telephone text,
    est_actif boolean NOT NULL DEFAULT true,
    date_derniere_connexion timestamptz,
    date_creation timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. PROFILS PARENTS (Liés à Supabase Auth auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.parent_profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nom_complet text NOT NULL,
    telephone text NOT NULL,
    telephone_normalise text UNIQUE NOT NULL,
    email text,
    est_actif boolean NOT NULL DEFAULT true,
    date_creation timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_profiles_tel ON public.parent_profiles (telephone_normalise);

-- ----------------------------------------------------------------------------
-- 3. FONCTIONS DE CONTRÔLE D'ACCÈS POUR LES POLITIQUES RLS
--    SECURITY DEFINER avec search_path verrouillé à public
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.staff_profiles
        WHERE id = auth.uid()
          AND est_actif = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_director()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.staff_profiles
        WHERE id = auth.uid()
          AND est_actif = true
          AND role = 'DIRECTEUR'
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_director() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_director() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. ENRICHISSEMENT IDEMPOTENT DE `eleves` & `paiements`
--    Conserve 100% des colonnes déjà créées par supabase_fedapay_schema.sql
-- ----------------------------------------------------------------------------
ALTER TABLE public.eleves
    ADD COLUMN IF NOT EXISTS nom text,
    ADD COLUMN IF NOT EXISTS prenom text,
    ADD COLUMN IF NOT EXISTS date_naissance text,
    ADD COLUMN IF NOT EXISTS annee_scolaire text NOT NULL DEFAULT '2027-2028',
    ADD COLUMN IF NOT EXISTS montant_don_total integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS parent_compte_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS nom_parent text,
    ADD COLUMN IF NOT EXISTS email_parent text,
    ADD COLUMN IF NOT EXISTS adresse_domicile text,
    ADD COLUMN IF NOT EXISTS annee_origine text,
    ADD COLUMN IF NOT EXISTS classe_precedente text,
    ADD COLUMN IF NOT EXISTS statut_fin_annee text,
    ADD COLUMN IF NOT EXISTS statut_reinscription text NOT NULL DEFAULT 'REINSCRIT',
    ADD COLUMN IF NOT EXISTS decision_bulletin text DEFAULT 'PASSAGE',
    ADD COLUMN IF NOT EXISTS moyenne_annuelle numeric(5,2),
    ADD COLUMN IF NOT EXISTS etablissement_origine text,
    ADD COLUMN IF NOT EXISTS motif_venue text,
    ADD COLUMN IF NOT EXISTS description_motif text,
    ADD COLUMN IF NOT EXISTS bulletin_nom_fichier text,
    ADD COLUMN IF NOT EXISTS extrait_naissance_nom_fichier text,
    ADD COLUMN IF NOT EXISTS statut_inscription text NOT NULL DEFAULT 'inscrit',
    ADD COLUMN IF NOT EXISTS date_inscription text,
    ADD COLUMN IF NOT EXISTS date_modification timestamptz DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_eleves_parent_compte_id ON public.eleves (parent_compte_id);
CREATE INDEX IF NOT EXISTS idx_eleves_annee_scolaire ON public.eleves (annee_scolaire);

ALTER TABLE public.paiements
    ADD COLUMN IF NOT EXISTS reference_quittance text,
    ADD COLUMN IF NOT EXISTS annee_scolaire text NOT NULL DEFAULT '2027-2028',
    ADD COLUMN IF NOT EXISTS parent_compte_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS eleve_matricule text,
    ADD COLUMN IF NOT EXISTS nom_eleve text,
    ADD COLUMN IF NOT EXISTS classe_eleve text,
    ADD COLUMN IF NOT EXISTS montant_scolarite integer,
    ADD COLUMN IF NOT EXISTS montant_don integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS mode_paiement text NOT NULL DEFAULT 'FEDAPAY',
    ADD COLUMN IF NOT EXISTS encaisse_par text NOT NULL DEFAULT 'PARENT_EN_LIGNE',
    ADD COLUMN IF NOT EXISTS statut_paiement text NOT NULL DEFAULT 'SUCCES',
    ADD COLUMN IF NOT EXISTS code_validation_otp text,
    ADD COLUMN IF NOT EXISTS qr_signature text,
    ADD COLUMN IF NOT EXISTS nom_payeur text,
    ADD COLUMN IF NOT EXISTS telephone_payeur text,
    ADD COLUMN IF NOT EXISTS nom_agent text,
    ADD COLUMN IF NOT EXISTS observations text,
    ADD COLUMN IF NOT EXISTS verified_by_webhook boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_paiements_parent_compte_id ON public.paiements (parent_compte_id);
CREATE INDEX IF NOT EXISTS idx_paiements_ref_quittance ON public.paiements (reference_quittance);

-- ----------------------------------------------------------------------------
-- 5. NOUVELLES TABLES MÉTIER (ADMISSIONS, TARIFS, AUDIT, INSTRUCTIONS IA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.demandes_admission (
    id text PRIMARY KEY,
    date_demande timestamptz NOT NULL DEFAULT now(),
    annee_scolaire text NOT NULL DEFAULT '2027-2028',
    parent_compte_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    nom_enfant text NOT NULL,
    prenom_enfant text NOT NULL,
    date_naissance text,
    classe_demandee text NOT NULL,
    nom_parent text NOT NULL,
    telephone_parent text NOT NULL,
    email_parent text,
    adresse_domicile text,
    est_nouvel_eleve boolean NOT NULL DEFAULT true,
    etablissement_origine text,
    decision_bulletin text DEFAULT 'PASSAGE',
    moyenne_annuelle numeric(5,2),
    motif_venue text DEFAULT 'DEMENAGEMENT',
    description_motif text,
    bulletin_nom_fichier text,
    bulletin_url text,
    extrait_naissance_nom_fichier text,
    extrait_naissance_url text,
    montant_don integer NOT NULL DEFAULT 0,
    statut_admission text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (statut_admission IN ('EN_ATTENTE', 'ACCEPTE', 'REFUSE')),
    matricule_attribue text,
    motif_refus text,
    observations_secretaire text,
    date_traitement timestamptz
);

CREATE INDEX IF NOT EXISTS idx_demandes_parent ON public.demandes_admission (parent_compte_id);
CREATE INDEX IF NOT EXISTS idx_demandes_statut ON public.demandes_admission (statut_admission);

CREATE TABLE IF NOT EXISTS public.tarifs_scolarite (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    annee_scolaire text NOT NULL,
    niveau text NOT NULL,
    montant_scolarite integer NOT NULL CHECK (montant_scolarite >= 0),
    frais_inscription integer NOT NULL DEFAULT 0 CHECK (frais_inscription >= 0),
    frais_annexes integer NOT NULL DEFAULT 0 CHECK (frais_annexes >= 0),
    total_exigible integer GENERATED ALWAYS AS (montant_scolarite + frais_inscription + frais_annexes) STORED,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (annee_scolaire, niveau)
);

CREATE TABLE IF NOT EXISTS public.journal_activites (
    id text PRIMARY KEY,
    date_action timestamptz NOT NULL DEFAULT now(),
    type_action text NOT NULL,
    auteur text NOT NULL,
    description text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    niveau_gravite text NOT NULL DEFAULT 'INFO' CHECK (niveau_gravite IN ('INFO', 'AVERTISSEMENT', 'CRITIQUE'))
);

CREATE INDEX IF NOT EXISTS idx_journal_date ON public.journal_activites (date_action DESC);

CREATE TABLE IF NOT EXISTS public.ai_instructions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    categorie text NOT NULL DEFAULT 'INFO' CHECK (categorie IN ('TARIF', 'PROGRAMME', 'PROCEDURE', 'URGENT', 'INFO')),
    titre text NOT NULL,
    contenu text NOT NULL,
    auteur text NOT NULL DEFAULT 'Secrétariat',
    est_actif boolean NOT NULL DEFAULT true,
    date_creation timestamptz NOT NULL DEFAULT now(),
    date_modification timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. FONCTIONS ATOMIQUES (RPC) POUR PAIEMENTS & RATTACHEMENT PARENT
-- ----------------------------------------------------------------------------

-- A) Validation serveur d'un paiement FedaPay (exclusivement appelée par l'Edge Function webhook via service_role)
CREATE OR REPLACE FUNCTION public.valider_paiement_fedapay(
    p_eleve_id uuid,
    p_montant integer,
    p_reference_fedapay text,
    p_nom_payeur text DEFAULT NULL,
    p_telephone_payeur text DEFAULT NULL,
    p_observations text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_eleve public.eleves%ROWTYPE;
    v_existing public.paiements%ROWTYPE;
    v_payment public.paiements%ROWTYPE;
    v_new_paid integer;
BEGIN
    IF p_montant IS NULL OR p_montant <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Montant invalide.');
    END IF;

    IF p_reference_fedapay IS NULL OR length(trim(p_reference_fedapay)) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Référence FedaPay manquante.');
    END IF;

    -- Idempotence : si la transaction a déjà été traitée, ne pas incrémenter une seconde fois
    SELECT * INTO v_existing
    FROM public.paiements
    WHERE reference_fedapay = trim(p_reference_fedapay);

    IF FOUND THEN
        SELECT * INTO v_eleve FROM public.eleves WHERE id = v_existing.eleve_id;
        RETURN jsonb_build_object(
            'ok', true,
            'duplicate', true,
            'paiement_id', v_existing.id,
            'montant_deja_paye', COALESCE(v_eleve.montant_deja_paye, 0)
        );
    END IF;

    -- Verrouille la ligne élève pour éviter toute condition de concurrence
    SELECT * INTO v_eleve
    FROM public.eleves
    WHERE id = p_eleve_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Élève introuvable.');
    END IF;

    v_new_paid := COALESCE(v_eleve.montant_deja_paye, 0) + p_montant;

    INSERT INTO public.paiements (
        eleve_id,
        montant,
        reference_fedapay,
        reference_quittance,
        statut,
        statut_paiement,
        annee_scolaire,
        parent_compte_id,
        eleve_matricule,
        nom_eleve,
        classe_eleve,
        montant_scolarite,
        montant_don,
        mode_paiement,
        encaisse_par,
        nom_payeur,
        telephone_payeur,
        observations,
        verified_by_webhook
    )
    VALUES (
        v_eleve.id,
        p_montant,
        trim(p_reference_fedapay),
        'FP-' || trim(p_reference_fedapay),
        'approved',
        'SUCCES',
        COALESCE(v_eleve.annee_scolaire, '2027-2028'),
        v_eleve.parent_compte_id,
        v_eleve.matricule,
        v_eleve.nom_complet,
        v_eleve.classe,
        p_montant,
        0,
        'FEDAPAY',
        'PARENT_EN_LIGNE',
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_telephone_payeur), ''), v_eleve.telephone_parent),
        COALESCE(p_observations, 'Paiement en ligne vérifié par webhook FedaPay'),
        true
    )
    RETURNING * INTO v_payment;

    UPDATE public.eleves
    SET montant_deja_paye = v_new_paid,
        date_modification = now()
    WHERE id = v_eleve.id;

    RETURN jsonb_build_object(
        'ok', true,
        'duplicate', false,
        'paiement_id', v_payment.id,
        'montant_deja_paye', v_new_paid
    );
END;
$$;

REVOKE ALL ON FUNCTION public.valider_paiement_fedapay(uuid, integer, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valider_paiement_fedapay(uuid, integer, text, text, text, text) TO service_role;

-- B) Encaissement au guichet espèces (réservé aux administrateurs authentifiés via Supabase Auth)
CREATE OR REPLACE FUNCTION public.enregistrer_paiement_guichet(
    p_eleve_id uuid,
    p_montant_scolarite integer,
    p_montant_don integer DEFAULT 0,
    p_reference text DEFAULT NULL,
    p_mode text DEFAULT 'ESPECES_GUICHET',
    p_nom_payeur text DEFAULT NULL,
    p_telephone_payeur text DEFAULT NULL,
    p_nom_agent text DEFAULT NULL,
    p_observations text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_eleve public.eleves%ROWTYPE;
    v_payment public.paiements%ROWTYPE;
    v_ref text;
    v_total integer;
    v_new_paid integer;
BEGIN
    IF NOT public.is_active_admin() THEN
        RAISE EXCEPTION 'Accès refusé : administrateur authentifié requis.';
    END IF;

    v_total := GREATEST(0, COALESCE(p_montant_scolarite, 0)) + GREATEST(0, COALESCE(p_montant_don, 0));
    IF v_total <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Le montant total doit être supérieur à 0.');
    END IF;

    SELECT * INTO v_eleve FROM public.eleves WHERE id = p_eleve_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Élève introuvable.');
    END IF;

    v_ref := COALESCE(NULLIF(trim(p_reference), ''), 'CASH-' || to_char(now(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::text, 1, 6));
    v_new_paid := COALESCE(v_eleve.montant_deja_paye, 0) + GREATEST(0, COALESCE(p_montant_scolarite, 0));

    INSERT INTO public.paiements (
        eleve_id,
        montant,
        reference_fedapay,
        reference_quittance,
        statut,
        statut_paiement,
        annee_scolaire,
        parent_compte_id,
        eleve_matricule,
        nom_eleve,
        classe_eleve,
        montant_scolarite,
        montant_don,
        mode_paiement,
        encaisse_par,
        nom_payeur,
        telephone_payeur,
        nom_agent,
        observations,
        verified_by_webhook
    )
    VALUES (
        v_eleve.id,
        v_total,
        v_ref,
        v_ref,
        'approved',
        'SUCCES',
        COALESCE(v_eleve.annee_scolaire, '2027-2028'),
        v_eleve.parent_compte_id,
        v_eleve.matricule,
        v_eleve.nom_complet,
        v_eleve.classe,
        GREATEST(0, COALESCE(p_montant_scolarite, 0)),
        GREATEST(0, COALESCE(p_montant_don, 0)),
        COALESCE(NULLIF(trim(p_mode), ''), 'ESPECES_GUICHET'),
        'SECRETAIRE_GUICHET',
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_telephone_payeur), ''), v_eleve.telephone_parent),
        COALESCE(NULLIF(trim(p_nom_agent), ''), 'Secrétariat'),
        p_observations,
        false
    )
    RETURNING * INTO v_payment;

    UPDATE public.eleves
    SET montant_deja_paye = v_new_paid,
        montant_don_total = COALESCE(montant_don_total, 0) + GREATEST(0, COALESCE(p_montant_don, 0)),
        date_modification = now()
    WHERE id = v_eleve.id;

    RETURN jsonb_build_object(
        'ok', true,
        'paiement_id', v_payment.id,
        'reference', v_payment.reference_quittance,
        'montant_deja_paye', v_new_paid
    );
END;
$$;

REVOKE ALL ON FUNCTION public.enregistrer_paiement_guichet(uuid, integer, integer, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enregistrer_paiement_guichet(uuid, integer, integer, text, text, text, text, text, text) TO authenticated, service_role;

-- C) Rattachement sécurisé d'un enfant à un compte parent connecté
CREATE OR REPLACE FUNCTION public.rattacher_enfant_parent(
    p_matricule text,
    p_telephone_parent text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_eleve public.eleves%ROWTYPE;
    v_tel_input text;
    v_tel_db text;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Connexion requise.');
    END IF;

    v_tel_input := right(regexp_replace(COALESCE(p_telephone_parent, ''), '\D', '', 'g'), 8);
    IF length(v_tel_input) < 8 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Numéro de téléphone invalide.');
    END IF;

    SELECT * INTO v_eleve
    FROM public.eleves
    WHERE upper(matricule) = upper(trim(p_matricule))
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Aucun élève trouvé avec ce matricule.');
    END IF;

    v_tel_db := right(regexp_replace(COALESCE(v_eleve.telephone_parent, ''), '\D', '', 'g'), 8);
    IF v_tel_db <> v_tel_input THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Le numéro de téléphone ne correspond pas au dossier de l’élève.');
    END IF;

    UPDATE public.eleves
    SET parent_compte_id = auth.uid(),
        date_modification = now()
    WHERE id = v_eleve.id;

    UPDATE public.paiements
    SET parent_compte_id = auth.uid()
    WHERE eleve_id = v_eleve.id
      AND parent_compte_id IS NULL;

    RETURN jsonb_build_object(
        'ok', true,
        'studentName', v_eleve.nom_complet,
        'matricule', v_eleve.matricule
    );
END;
$$;

REVOKE ALL ON FUNCTION public.rattacher_enfant_parent(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rattacher_enfant_parent(text, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. POLITIQUES ROW LEVEL SECURITY (RLS) DURCIES
-- ----------------------------------------------------------------------------

-- A) TABLE `eleves`
-- Lecture ouverte pour la recherche parent avant paiement ; écriture STRICTEMENT réservée aux admins authentifiés
ALTER TABLE public.eleves ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lecture eleves" ON public.eleves;
DROP POLICY IF EXISTS "Ajout eleves" ON public.eleves;
DROP POLICY IF EXISTS "Mise a jour eleves" ON public.eleves;
DROP POLICY IF EXISTS "Suppression eleves" ON public.eleves;
DROP POLICY IF EXISTS "eleves_select_public" ON public.eleves;
DROP POLICY IF EXISTS "eleves_insert_admin" ON public.eleves;
DROP POLICY IF EXISTS "eleves_update_admin" ON public.eleves;
DROP POLICY IF EXISTS "eleves_delete_admin" ON public.eleves;

CREATE POLICY "eleves_select_public"
    ON public.eleves FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "eleves_insert_admin"
    ON public.eleves FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_admin() AND scolarite_totale >= 0 AND montant_deja_paye >= 0);

CREATE POLICY "eleves_update_admin"
    ON public.eleves FOR UPDATE
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin() AND scolarite_totale >= 0 AND montant_deja_paye >= 0);

CREATE POLICY "eleves_delete_admin"
    ON public.eleves FOR DELETE
    TO authenticated
    USING (public.is_active_admin());

-- B) TABLE `paiements`
-- Lecture ouverte pour consultation des reçus / vérification QR ;
-- INSERT strictement interdit à `anon` :
--   - Paiements FedaPay : insérés uniquement par la Edge Function (service_role) après vérification webhook
--   - Paiements guichet : insérés uniquement par un admin authentifié (is_active_admin())
ALTER TABLE public.paiements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lecture paiements" ON public.paiements;
DROP POLICY IF EXISTS "Enregistrement paiements" ON public.paiements;
DROP POLICY IF EXISTS "paiements_select_public" ON public.paiements;
DROP POLICY IF EXISTS "paiements_insert_admin" ON public.paiements;
DROP POLICY IF EXISTS "paiements_update_admin" ON public.paiements;
DROP POLICY IF EXISTS "paiements_delete_director" ON public.paiements;

CREATE POLICY "paiements_select_public"
    ON public.paiements FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "paiements_insert_admin"
    ON public.paiements FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_admin() AND montant > 0 AND length(trim(reference_fedapay)) > 0);

CREATE POLICY "paiements_update_admin"
    ON public.paiements FOR UPDATE
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

CREATE POLICY "paiements_delete_director"
    ON public.paiements FOR DELETE
    TO authenticated
    USING (public.is_director());

-- C) TABLE `staff_profiles`
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_select_self_or_admin" ON public.staff_profiles;
DROP POLICY IF EXISTS "staff_insert_director" ON public.staff_profiles;
DROP POLICY IF EXISTS "staff_update_director" ON public.staff_profiles;
DROP POLICY IF EXISTS "staff_delete_director" ON public.staff_profiles;

CREATE POLICY "staff_select_self_or_admin"
    ON public.staff_profiles FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.is_active_admin());

CREATE POLICY "staff_insert_director"
    ON public.staff_profiles FOR INSERT
    TO authenticated
    WITH CHECK (public.is_director());

CREATE POLICY "staff_update_director"
    ON public.staff_profiles FOR UPDATE
    TO authenticated
    USING (public.is_director())
    WITH CHECK (public.is_director());

CREATE POLICY "staff_delete_director"
    ON public.staff_profiles FOR DELETE
    TO authenticated
    USING (public.is_director());

-- D) TABLE `parent_profiles`
ALTER TABLE public.parent_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "parent_select_self_or_admin" ON public.parent_profiles;
DROP POLICY IF EXISTS "parent_insert_self" ON public.parent_profiles;
DROP POLICY IF EXISTS "parent_update_self_or_admin" ON public.parent_profiles;

CREATE POLICY "parent_select_self_or_admin"
    ON public.parent_profiles FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.is_active_admin());

CREATE POLICY "parent_insert_self"
    ON public.parent_profiles FOR INSERT
    TO authenticated
    WITH CHECK (id = auth.uid());

CREATE POLICY "parent_update_self_or_admin"
    ON public.parent_profiles FOR UPDATE
    TO authenticated
    USING (id = auth.uid() OR public.is_active_admin())
    WITH CHECK (id = auth.uid() OR public.is_active_admin());

-- E) TABLE `demandes_admission`
ALTER TABLE public.demandes_admission ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "demandes_select_owner_or_admin" ON public.demandes_admission;
DROP POLICY IF EXISTS "demandes_insert_owner_or_admin" ON public.demandes_admission;
DROP POLICY IF EXISTS "demandes_update_admin" ON public.demandes_admission;
DROP POLICY IF EXISTS "demandes_delete_admin" ON public.demandes_admission;

CREATE POLICY "demandes_select_owner_or_admin"
    ON public.demandes_admission FOR SELECT
    TO authenticated
    USING (parent_compte_id = auth.uid() OR public.is_active_admin());

CREATE POLICY "demandes_insert_owner_or_admin"
    ON public.demandes_admission FOR INSERT
    TO authenticated
    WITH CHECK (parent_compte_id = auth.uid() OR public.is_active_admin());

CREATE POLICY "demandes_update_admin"
    ON public.demandes_admission FOR UPDATE
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

CREATE POLICY "demandes_delete_admin"
    ON public.demandes_admission FOR DELETE
    TO authenticated
    USING (public.is_active_admin());

-- F) TABLE `tarifs_scolarite`
ALTER TABLE public.tarifs_scolarite ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tarifs_select_public" ON public.tarifs_scolarite;
DROP POLICY IF EXISTS "tarifs_write_admin" ON public.tarifs_scolarite;

CREATE POLICY "tarifs_select_public"
    ON public.tarifs_scolarite FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "tarifs_write_admin"
    ON public.tarifs_scolarite FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

-- G) TABLE `journal_activites` (Audit immuable)
ALTER TABLE public.journal_activites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_select_admin" ON public.journal_activites;
DROP POLICY IF EXISTS "audit_insert_admin" ON public.journal_activites;

CREATE POLICY "audit_select_admin"
    ON public.journal_activites FOR SELECT
    TO authenticated
    USING (public.is_active_admin());

CREATE POLICY "audit_insert_admin"
    ON public.journal_activites FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_admin());

-- H) TABLE `ai_instructions`
ALTER TABLE public.ai_instructions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_select_active_or_admin" ON public.ai_instructions;
DROP POLICY IF EXISTS "ai_write_admin" ON public.ai_instructions;

CREATE POLICY "ai_select_active_or_admin"
    ON public.ai_instructions FOR SELECT
    TO anon, authenticated
    USING (est_actif = true OR public.is_active_admin());

CREATE POLICY "ai_write_admin"
    ON public.ai_instructions FOR ALL
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 8. BUCKET SUPABASE STORAGE `documents` (BULLETINS & EXTRAITS)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "documents_upload_authenticated" ON storage.objects;
DROP POLICY IF EXISTS "documents_read_owner_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "documents_delete_admin" ON storage.objects;

CREATE POLICY "documents_upload_authenticated"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'documents'
        AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_active_admin())
    );

CREATE POLICY "documents_read_owner_or_admin"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'documents'
        AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_active_admin())
    );

CREATE POLICY "documents_delete_admin"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (bucket_id = 'documents' AND public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 9. TARIFS OFFICIELS PAR DÉFAUT (2027-2028)
-- ----------------------------------------------------------------------------
INSERT INTO public.tarifs_scolarite (annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes)
VALUES
    ('2027-2028', '6ème', 165000, 20000, 15000),
    ('2027-2028', '5ème', 170000, 20000, 15000),
    ('2027-2028', '4ème', 180000, 20000, 15000),
    ('2027-2028', '3ème', 195000, 25000, 20000),
    ('2027-2028', '2nde A', 225000, 25000, 20000),
    ('2027-2028', '2nde C', 235000, 25000, 20000),
    ('2027-2028', '1ère A', 240000, 25000, 20000),
    ('2027-2028', '1ère D', 250000, 25000, 20000),
    ('2027-2028', 'Tle A', 260000, 30000, 25000),
    ('2027-2028', 'Tle D', 270000, 30000, 25000)
ON CONFLICT (annee_scolaire, niveau) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 10. PROMOTION DU PREMIER DIRECTEUR (EXÉCUTER APRÈS CRÉATION DU COMPTE AUTH)
-- ----------------------------------------------------------------------------
-- 1. Dans Supabase Dashboard > Authentication > Users > Add User,
--    créez votre compte email + mot de passe (ex: directeur@excellence-avenir.bf).
-- 2. Décommentez et exécutez la requête ci-dessous avec VOTRE email :
--
-- INSERT INTO public.staff_profiles (id, nom_complet, email, role, est_actif)
-- SELECT id, 'Directeur Général', email, 'DIRECTEUR', true
-- FROM auth.users
-- WHERE email = 'directeur@excellence-avenir.bf'
-- ON CONFLICT (id) DO UPDATE SET role = 'DIRECTEUR', est_actif = true;
