-- ============================================================================
-- SCRIPT SQL COMPLET & IDEMPOTENT — EDUPAY SCOLARITÉ (SUPABASE)
-- Contient TOUTES les tables utilisées par l'application :
--   1. public.staff_profiles       (Comptes équipe : Directeur, Secrétaire, Caissier)
--   2. public.parent_profiles      (Comptes parents liés à Supabase Auth)
--   3. public.eleves               (Dossiers élèves & soldes de scolarité)
--   4. public.paiements            (Paiements FedaPay & encaissements guichet)
--   5. public.recus                (Quittances / reçus officiels vérifiables)
--   6. public.demandes_admission   (Demandes de place & justificatifs)
--   7. public.messages             (Messagerie privée Parents <-> Secrétariat)
--   8. public.tarifs_scolarite     (Grille tarifaire officielle par niveau)
--   9. public.journal_activites    (Journal d'audit immuable)
--  10. public.ai_instructions      (Annonces & consignes du secrétariat)
--  + Bucket privé Storage `documents`
--  + Fonctions RPC atomiques (webhook FedaPay, guichet espèces, rattachement parent)
--  + Politiques Row Level Security (RLS) activées partout
--  + Rechargement automatique du cache PostgREST (`NOTIFY pgrst, 'reload schema';`)
--
-- À exécuter dans : Supabase Dashboard > SQL Editor > New Query > Run
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. TABLE `public.staff_profiles`
-- ============================================================================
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

-- ============================================================================
-- 2. TABLE `public.parent_profiles`
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.parent_profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nom_complet text NOT NULL,
    telephone text NOT NULL,
    telephone_normalise text UNIQUE NOT NULL,
    email text,
    est_actif boolean NOT NULL DEFAULT true,
    date_creation timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_profiles_tel
    ON public.parent_profiles (telephone_normalise);

-- ============================================================================
-- FONCTIONS DE CONTRÔLE D'ACCÈS (UTILISÉES PAR LES POLITIQUES RLS)
-- ============================================================================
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

-- ============================================================================
-- 3. TABLE `public.eleves`
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.eleves (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    matricule text UNIQUE NOT NULL,
    nom_complet text NOT NULL,
    classe text NOT NULL,
    scolarite_totale integer NOT NULL CHECK (scolarite_totale >= 0),
    montant_deja_paye integer NOT NULL DEFAULT 0 CHECK (montant_deja_paye >= 0),
    telephone_parent text NOT NULL
);

-- Colonnes étendues ajoutées de manière idempotente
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

CREATE INDEX IF NOT EXISTS idx_eleves_matricule ON public.eleves (matricule);
CREATE INDEX IF NOT EXISTS idx_eleves_nom_complet ON public.eleves (nom_complet);
CREATE INDEX IF NOT EXISTS idx_eleves_classe ON public.eleves (classe);
CREATE INDEX IF NOT EXISTS idx_eleves_parent_compte_id ON public.eleves (parent_compte_id);
CREATE INDEX IF NOT EXISTS idx_eleves_annee_scolaire ON public.eleves (annee_scolaire);

-- ============================================================================
-- 4. TABLE `public.paiements`
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.paiements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    eleve_id uuid NOT NULL REFERENCES public.eleves(id) ON DELETE CASCADE,
    montant integer NOT NULL CHECK (montant > 0),
    reference_fedapay text UNIQUE NOT NULL,
    statut text NOT NULL DEFAULT 'approved',
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Colonnes étendues ajoutées de manière idempotente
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

CREATE INDEX IF NOT EXISTS idx_paiements_eleve_id ON public.paiements (eleve_id);
CREATE INDEX IF NOT EXISTS idx_paiements_created_at ON public.paiements (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paiements_reference ON public.paiements (reference_fedapay);
CREATE INDEX IF NOT EXISTS idx_paiements_ref_quittance ON public.paiements (reference_quittance);
CREATE INDEX IF NOT EXISTS idx_paiements_parent_compte_id ON public.paiements (parent_compte_id);

-- ============================================================================
-- 5. TABLE `public.recus` (Quittances officielles)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.recus (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    numero_recu text UNIQUE NOT NULL,
    paiement_id uuid NOT NULL UNIQUE REFERENCES public.paiements(id) ON DELETE CASCADE,
    eleve_id uuid NOT NULL REFERENCES public.eleves(id) ON DELETE CASCADE,
    parent_compte_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    eleve_matricule text NOT NULL,
    nom_eleve text NOT NULL,
    classe_eleve text NOT NULL,
    annee_scolaire text NOT NULL DEFAULT '2027-2028',
    montant_total integer NOT NULL CHECK (montant_total > 0),
    montant_scolarite integer NOT NULL DEFAULT 0 CHECK (montant_scolarite >= 0),
    montant_don integer NOT NULL DEFAULT 0 CHECK (montant_don >= 0),
    solde_restant_apres integer NOT NULL DEFAULT 0 CHECK (solde_restant_apres >= 0),
    mode_paiement text NOT NULL DEFAULT 'FEDAPAY',
    nom_payeur text,
    nom_agent text,
    hash_verification text,
    est_valide boolean NOT NULL DEFAULT true,
    date_emission timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recus_eleve_id ON public.recus (eleve_id);
CREATE INDEX IF NOT EXISTS idx_recus_parent_compte_id ON public.recus (parent_compte_id);
CREATE INDEX IF NOT EXISTS idx_recus_numero ON public.recus (numero_recu);
CREATE INDEX IF NOT EXISTS idx_recus_date_emission ON public.recus (date_emission DESC);

-- ============================================================================
-- 6. TABLE `public.demandes_admission` (Demandes de place)
-- ============================================================================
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
CREATE INDEX IF NOT EXISTS idx_demandes_date ON public.demandes_admission (date_demande DESC);

-- ============================================================================
-- 7. TABLE `public.messages` (Messagerie privée Parents <-> Secrétariat)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    demande_id text REFERENCES public.demandes_admission(id) ON DELETE SET NULL,
    paiement_id uuid REFERENCES public.paiements(id) ON DELETE SET NULL,
    categorie text NOT NULL DEFAULT 'INFO' CHECK (
        categorie IN ('ADMISSION_ACCEPTEE', 'ADMISSION_REFUSEE', 'PAIEMENT_VALIDE', 'PAIEMENT_REJETE', 'INFO', 'REPONSE_PARENT')
    ),
    expediteur text NOT NULL DEFAULT 'SECRETARIAT' CHECK (expediteur IN ('SECRETARIAT', 'PARENT')),
    sujet text NOT NULL,
    contenu text NOT NULL,
    motif text,
    est_lu boolean NOT NULL DEFAULT false,
    date_lecture timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_parent_id ON public.messages (parent_id);
CREATE INDEX IF NOT EXISTS idx_messages_demande_id ON public.messages (demande_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON public.messages (created_at DESC);

-- ============================================================================
-- 8. TABLE `public.tarifs_scolarite`
-- ============================================================================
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

-- ============================================================================
-- 9. TABLE `public.journal_activites` (Audit immuable)
-- ============================================================================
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

-- ============================================================================
-- 10. TABLE `public.ai_instructions` (Annonces & consignes secrétariat)
-- ============================================================================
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

-- ============================================================================
-- FONCTIONS ATOMIQUES (RPC) : PAIEMENT FEDAPAY, GUICHET & RATTACHEMENT PARENT
-- ============================================================================

-- A) Validation serveur d'un paiement FedaPay (Edge Function via service_role uniquement)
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
    v_recu_num text;
    v_new_paid integer;
    v_remaining integer;
BEGIN
    IF p_montant IS NULL OR p_montant <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Montant invalide.');
    END IF;

    IF p_reference_fedapay IS NULL OR length(trim(p_reference_fedapay)) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Référence FedaPay manquante.');
    END IF;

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

    SELECT * INTO v_eleve FROM public.eleves WHERE id = p_eleve_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Élève introuvable.');
    END IF;

    v_recu_num := 'FP-' || trim(p_reference_fedapay);
    v_new_paid := COALESCE(v_eleve.montant_deja_paye, 0) + p_montant;
    v_remaining := GREATEST(0, COALESCE(v_eleve.scolarite_totale, 0) - v_new_paid);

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
        v_recu_num,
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

    INSERT INTO public.recus (
        numero_recu,
        paiement_id,
        eleve_id,
        parent_compte_id,
        eleve_matricule,
        nom_eleve,
        classe_eleve,
        annee_scolaire,
        montant_total,
        montant_scolarite,
        montant_don,
        solde_restant_apres,
        mode_paiement,
        nom_payeur,
        nom_agent,
        hash_verification
    )
    VALUES (
        v_recu_num,
        v_payment.id,
        v_eleve.id,
        v_eleve.parent_compte_id,
        v_eleve.matricule,
        v_eleve.nom_complet,
        v_eleve.classe,
        COALESCE(v_eleve.annee_scolaire, '2027-2028'),
        p_montant,
        p_montant,
        0,
        v_remaining,
        'FEDAPAY',
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        'Webhook FedaPay',
        encode(digest(v_recu_num || '|' || v_eleve.matricule || '|' || p_montant::text, 'sha256'), 'hex')
    )
    ON CONFLICT (paiement_id) DO NOTHING;

    UPDATE public.eleves
    SET montant_deja_paye = v_new_paid,
        date_modification = now()
    WHERE id = v_eleve.id;

    IF v_eleve.parent_compte_id IS NOT NULL THEN
        INSERT INTO public.messages (
            parent_id,
            paiement_id,
            categorie,
            expediteur,
            sujet,
            contenu
        )
        VALUES (
            v_eleve.parent_compte_id,
            v_payment.id,
            'PAIEMENT_VALIDE',
            'SECRETARIAT',
            'Paiement FedaPay confirmé — ' || v_recu_num,
            'Votre paiement de ' || p_montant::text || ' FCFA pour ' || v_eleve.nom_complet || ' (' || v_eleve.matricule || ') a été validé. Votre reçu officiel est disponible.'
        );
    END IF;

    RETURN jsonb_build_object(
        'ok', true,
        'duplicate', false,
        'paiement_id', v_payment.id,
        'numero_recu', v_recu_num,
        'montant_deja_paye', v_new_paid
    );
END;
$$;

REVOKE ALL ON FUNCTION public.valider_paiement_fedapay(uuid, integer, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.valider_paiement_fedapay(uuid, integer, text, text, text, text) TO service_role;

-- B) Encaissement au guichet espèces (réservé aux administrateurs authentifiés)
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
    v_scol integer;
    v_don integer;
    v_total integer;
    v_new_paid integer;
    v_remaining integer;
BEGIN
    IF NOT public.is_active_admin() THEN
        RAISE EXCEPTION 'Accès refusé : administrateur authentifié requis.';
    END IF;

    v_scol := GREATEST(0, COALESCE(p_montant_scolarite, 0));
    v_don := GREATEST(0, COALESCE(p_montant_don, 0));
    v_total := v_scol + v_don;

    IF v_total <= 0 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Le montant total doit être supérieur à 0.');
    END IF;

    SELECT * INTO v_eleve FROM public.eleves WHERE id = p_eleve_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'Élève introuvable.');
    END IF;

    v_ref := COALESCE(
        NULLIF(trim(p_reference), ''),
        'CASH-' || to_char(now(), 'YYYYMMDD-HH24MISS') || '-' || substr(gen_random_uuid()::text, 1, 6)
    );
    v_new_paid := COALESCE(v_eleve.montant_deja_paye, 0) + v_scol;
    v_remaining := GREATEST(0, COALESCE(v_eleve.scolarite_totale, 0) - v_new_paid);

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
        v_scol,
        v_don,
        COALESCE(NULLIF(trim(p_mode), ''), 'ESPECES_GUICHET'),
        'SECRETAIRE_GUICHET',
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_telephone_payeur), ''), v_eleve.telephone_parent),
        COALESCE(NULLIF(trim(p_nom_agent), ''), 'Secrétariat'),
        p_observations,
        false
    )
    RETURNING * INTO v_payment;

    INSERT INTO public.recus (
        numero_recu,
        paiement_id,
        eleve_id,
        parent_compte_id,
        eleve_matricule,
        nom_eleve,
        classe_eleve,
        annee_scolaire,
        montant_total,
        montant_scolarite,
        montant_don,
        solde_restant_apres,
        mode_paiement,
        nom_payeur,
        nom_agent,
        hash_verification
    )
    VALUES (
        v_ref,
        v_payment.id,
        v_eleve.id,
        v_eleve.parent_compte_id,
        v_eleve.matricule,
        v_eleve.nom_complet,
        v_eleve.classe,
        COALESCE(v_eleve.annee_scolaire, '2027-2028'),
        v_total,
        v_scol,
        v_don,
        v_remaining,
        COALESCE(NULLIF(trim(p_mode), ''), 'ESPECES_GUICHET'),
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_nom_agent), ''), 'Secrétariat'),
        encode(digest(v_ref || '|' || v_eleve.matricule || '|' || v_total::text, 'sha256'), 'hex')
    )
    ON CONFLICT (paiement_id) DO NOTHING;

    UPDATE public.eleves
    SET montant_deja_paye = v_new_paid,
        montant_don_total = COALESCE(montant_don_total, 0) + v_don,
        date_modification = now()
    WHERE id = v_eleve.id;

    RETURN jsonb_build_object(
        'ok', true,
        'paiement_id', v_payment.id,
        'reference', v_ref,
        'montant_deja_paye', v_new_paid
    );
END;
$$;

REVOKE ALL ON FUNCTION public.enregistrer_paiement_guichet(uuid, integer, integer, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enregistrer_paiement_guichet(uuid, integer, integer, text, text, text, text, text, text) TO authenticated, service_role;

-- C) Rattachement sécurisé d'un enfant à un parent authentifié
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

    UPDATE public.recus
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

-- ============================================================================
-- POLITIQUES ROW LEVEL SECURITY (RLS) ACTIVÉES SUR TOUTES LES TABLES
-- ============================================================================

-- 1. `staff_profiles`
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

-- 2. `parent_profiles`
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

-- 3. `eleves`
-- Lecture ouverte pour recherche avant paiement ; écriture STRICTEMENT réservée aux admins authentifiés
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

-- 4. `paiements`
-- Lecture ouverte pour consultation des reçus / vérification QR ; écriture réservée aux admins ou webhook serveur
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

-- 5. `recus`
-- Les parents authentifiés ne lisent QUE leurs propres reçus ; les admins voient et gèrent tout
ALTER TABLE public.recus ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "recus_select_owner_or_admin" ON public.recus;
DROP POLICY IF EXISTS "recus_insert_admin" ON public.recus;
DROP POLICY IF EXISTS "recus_update_admin" ON public.recus;
DROP POLICY IF EXISTS "recus_delete_director" ON public.recus;

CREATE POLICY "recus_select_owner_or_admin"
    ON public.recus FOR SELECT
    TO authenticated
    USING (parent_compte_id = auth.uid() OR public.is_active_admin());

CREATE POLICY "recus_insert_admin"
    ON public.recus FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_admin());

CREATE POLICY "recus_update_admin"
    ON public.recus FOR UPDATE
    TO authenticated
    USING (public.is_active_admin())
    WITH CHECK (public.is_active_admin());

CREATE POLICY "recus_delete_director"
    ON public.recus FOR DELETE
    TO authenticated
    USING (public.is_director());

-- 6. `demandes_admission`
-- Les parents authentifiés créent et suivent uniquement leurs propres demandes de place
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

-- 7. `messages`
-- Les parents authentifiés lisent, envoient et marquent comme lus uniquement leurs propres messages
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "messages_select_owner_or_admin" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_owner_or_admin" ON public.messages;
DROP POLICY IF EXISTS "messages_update_owner_or_admin" ON public.messages;
DROP POLICY IF EXISTS "messages_delete_admin" ON public.messages;

CREATE POLICY "messages_select_owner_or_admin"
    ON public.messages FOR SELECT
    TO authenticated
    USING (parent_id = auth.uid() OR public.is_active_admin());

CREATE POLICY "messages_insert_owner_or_admin"
    ON public.messages FOR INSERT
    TO authenticated
    WITH CHECK ((parent_id = auth.uid() AND expediteur = 'PARENT') OR public.is_active_admin());

CREATE POLICY "messages_update_owner_or_admin"
    ON public.messages FOR UPDATE
    TO authenticated
    USING (parent_id = auth.uid() OR public.is_active_admin())
    WITH CHECK (parent_id = auth.uid() OR public.is_active_admin());

CREATE POLICY "messages_delete_admin"
    ON public.messages FOR DELETE
    TO authenticated
    USING (public.is_active_admin());

-- 8. `tarifs_scolarite`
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

-- 9. `journal_activites` (Audit immuable)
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

-- 10. `ai_instructions`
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

-- ============================================================================
-- BUCKET PRIVÉ SUPABASE STORAGE `documents` (BULLETINS & EXTRAITS)
-- ============================================================================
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

-- ============================================================================
-- DONNÉES INITIALES : GRILLE TARIFAIRE OFFICIELLE (2027-2028)
-- ============================================================================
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

-- ============================================================================
-- RECHARGEMENT IMMÉDIAT DU CACHE DE SCHÉMA POSTGREST
-- ============================================================================
NOTIFY pgrst, 'reload schema';
