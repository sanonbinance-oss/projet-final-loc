-- ============================================================================
-- SCRIPT SQL DE RÉINITIALISATION COMPLÈTE — EDUPAY SCOLARITÉ (SUPABASE)
-- Repart d'une base `public` vierge sans conflit de colonnes (NE TOUCHE PAS à `auth`)
-- À exécuter dans : Supabase Dashboard > SQL Editor > New Query > Run
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. NETTOYAGE PROPRE DU SCHÉMA `public` (VUES, TABLES, FONCTIONS)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.vue_solde_eleves CASCADE;
DROP VIEW IF EXISTS public.vue_paiements_complets CASCADE;

DROP TABLE IF EXISTS public.messages CASCADE;
DROP TABLE IF EXISTS public.recus CASCADE;
DROP TABLE IF EXISTS public.paiements CASCADE;
DROP TABLE IF EXISTS public.demandes_admission CASCADE;
DROP TABLE IF EXISTS public.inscriptions_annuelles CASCADE;
DROP TABLE IF EXISTS public.documents_stockes CASCADE;
DROP TABLE IF EXISTS public.journal_activites CASCADE;
DROP TABLE IF EXISTS public.ai_instructions CASCADE;
DROP TABLE IF EXISTS public.tarifs_scolarite CASCADE;
DROP TABLE IF EXISTS public.eleves CASCADE;
DROP TABLE IF EXISTS public.parent_profiles CASCADE;
DROP TABLE IF EXISTS public.staff_profiles CASCADE;

DROP FUNCTION IF EXISTS public.rattacher_enfant_parent(text, text) CASCADE;
DROP FUNCTION IF EXISTS public.enregistrer_paiement_guichet(uuid, integer, integer, text, text, text, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.valider_paiement_fedapay(uuid, integer, text, text, text, text) CASCADE;
DROP FUNCTION IF EXISTS public.is_director() CASCADE;
DROP FUNCTION IF EXISTS public.is_active_admin() CASCADE;
DROP FUNCTION IF EXISTS public.set_date_modification() CASCADE;
DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;

-- ----------------------------------------------------------------------------
-- 2. FONCTIONS UTILITAIRES DE TRIGGERS (HORODATAGE AUTOMATIQUE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_date_modification()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.date_modification := now();
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. CRÉATION DES TABLES (NOMS & COLONNES EXACTEMENT ALIGNÉS SUR LE CODE)
-- ----------------------------------------------------------------------------

-- 3.1 `public.staff_profiles` (Équipe administrative liée à Supabase Auth)
CREATE TABLE public.staff_profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nom_complet text NOT NULL,
    email text UNIQUE NOT NULL,
    role text NOT NULL DEFAULT 'SECRETAIRE' CHECK (role IN ('DIRECTEUR', 'SECRETAIRE', 'CAISSIER')),
    telephone text,
    est_actif boolean NOT NULL DEFAULT true,
    date_derniere_connexion timestamptz,
    date_creation timestamptz NOT NULL DEFAULT now()
);

-- 3.2 `public.parent_profiles` (Comptes parents liés à Supabase Auth)
CREATE TABLE public.parent_profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nom_complet text NOT NULL,
    telephone text NOT NULL,
    telephone_normalise text UNIQUE NOT NULL,
    email text,
    est_actif boolean NOT NULL DEFAULT true,
    date_creation timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_parent_profiles_tel ON public.parent_profiles (telephone_normalise);

-- 3.3 `public.eleves` (Dossiers élèves & soldes de scolarité)
CREATE TABLE public.eleves (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    matricule text UNIQUE NOT NULL,
    nom_complet text NOT NULL,
    nom text,
    prenom text,
    date_naissance text,
    classe text NOT NULL,
    annee_scolaire text NOT NULL DEFAULT '2027-2028',
    scolarite_totale integer NOT NULL CHECK (scolarite_totale >= 0),
    montant_deja_paye integer NOT NULL DEFAULT 0 CHECK (montant_deja_paye >= 0),
    montant_don_total integer NOT NULL DEFAULT 0 CHECK (montant_don_total >= 0),
    parent_compte_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    nom_parent text,
    telephone_parent text NOT NULL,
    email_parent text,
    adresse_domicile text,
    annee_origine text,
    classe_precedente text,
    statut_fin_annee text CHECK (statut_fin_annee IS NULL OR statut_fin_annee IN ('PASSANT', 'REDOUBLANT')),
    statut_reinscription text NOT NULL DEFAULT 'REINSCRIT' CHECK (statut_reinscription IN ('EN_ATTENTE_REINSCRIPTION', 'REINSCRIT')),
    decision_bulletin text DEFAULT 'PASSAGE' CHECK (decision_bulletin IS NULL OR decision_bulletin IN ('PASSAGE', 'REDOUBLEMENT', 'NOUVEAU_CYCLE')),
    moyenne_annuelle numeric(5,2),
    etablissement_origine text,
    motif_venue text CHECK (motif_venue IS NULL OR motif_venue IN ('DEMENAGEMENT', 'EXCLUSION_PROBLEME', 'RAPPROCHEMENT', 'EXCELLENCE', 'AUTRE')),
    description_motif text,
    bulletin_nom_fichier text,
    extrait_naissance_nom_fichier text,
    statut_inscription text NOT NULL DEFAULT 'inscrit' CHECK (statut_inscription IN ('inscrit', 'radie')),
    date_inscription text DEFAULT to_char(now(), 'YYYY-MM-DD'),
    date_modification timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_eleves_matricule ON public.eleves (matricule);
CREATE INDEX idx_eleves_nom_complet ON public.eleves (nom_complet);
CREATE INDEX idx_eleves_classe ON public.eleves (classe);
CREATE INDEX idx_eleves_parent_compte_id ON public.eleves (parent_compte_id);
CREATE INDEX idx_eleves_annee_scolaire ON public.eleves (annee_scolaire);

CREATE TRIGGER trg_eleves_date_modification
    BEFORE UPDATE ON public.eleves
    FOR EACH ROW
    EXECUTE FUNCTION public.set_date_modification();

-- 3.4 `public.paiements` (Transactions FedaPay & guichet espèces)
CREATE TABLE public.paiements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    eleve_id uuid NOT NULL REFERENCES public.eleves(id) ON DELETE CASCADE,
    montant integer NOT NULL CHECK (montant > 0),
    reference_fedapay text UNIQUE NOT NULL,
    reference_quittance text,
    statut text NOT NULL DEFAULT 'approved',
    statut_paiement text NOT NULL DEFAULT 'SUCCES' CHECK (statut_paiement IN ('SUCCES', 'EN_COURS', 'ECHOUE', 'EN_ATTENTE_VERIFICATION')),
    annee_scolaire text NOT NULL DEFAULT '2027-2028',
    parent_compte_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    eleve_matricule text,
    nom_eleve text,
    classe_eleve text,
    montant_scolarite integer DEFAULT 0 CHECK (montant_scolarite >= 0),
    montant_don integer NOT NULL DEFAULT 0 CHECK (montant_don >= 0),
    mode_paiement text NOT NULL DEFAULT 'FEDAPAY',
    encaisse_par text NOT NULL DEFAULT 'PARENT_EN_LIGNE' CHECK (encaisse_par IN ('PARENT_EN_LIGNE', 'SECRETAIRE_GUICHET')),
    code_validation_otp text,
    qr_signature text,
    nom_payeur text,
    telephone_payeur text,
    nom_agent text,
    observations text,
    verified_by_webhook boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_paiements_eleve_id ON public.paiements (eleve_id);
CREATE INDEX idx_paiements_created_at ON public.paiements (created_at DESC);
CREATE INDEX idx_paiements_reference_fedapay ON public.paiements (reference_fedapay);
CREATE INDEX idx_paiements_ref_quittance ON public.paiements (reference_quittance);
CREATE INDEX idx_paiements_parent_compte_id ON public.paiements (parent_compte_id);

-- 3.5 `public.recus` (Quittances officielles liées aux paiements)
CREATE TABLE public.recus (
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

CREATE INDEX idx_recus_eleve_id ON public.recus (eleve_id);
CREATE INDEX idx_recus_parent_compte_id ON public.recus (parent_compte_id);
CREATE INDEX idx_recus_numero ON public.recus (numero_recu);
CREATE INDEX idx_recus_date_emission ON public.recus (date_emission DESC);

-- 3.6 `public.demandes_admission` (Demandes de place & pièces justificatives)
CREATE TABLE public.demandes_admission (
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
    decision_bulletin text DEFAULT 'PASSAGE' CHECK (decision_bulletin IS NULL OR decision_bulletin IN ('PASSAGE', 'REDOUBLEMENT', 'NOUVEAU_CYCLE')),
    moyenne_annuelle numeric(5,2),
    motif_venue text DEFAULT 'DEMENAGEMENT' CHECK (motif_venue IS NULL OR motif_venue IN ('DEMENAGEMENT', 'EXCLUSION_PROBLEME', 'RAPPROCHEMENT', 'EXCELLENCE', 'AUTRE')),
    description_motif text,
    bulletin_nom_fichier text,
    bulletin_url text,
    extrait_naissance_nom_fichier text,
    extrait_naissance_url text,
    montant_don integer NOT NULL DEFAULT 0 CHECK (montant_don >= 0),
    statut_admission text NOT NULL DEFAULT 'EN_ATTENTE' CHECK (statut_admission IN ('EN_ATTENTE', 'ACCEPTE', 'REFUSE')),
    matricule_attribue text,
    motif_refus text,
    observations_secretaire text,
    date_traitement timestamptz
);

CREATE INDEX idx_demandes_parent ON public.demandes_admission (parent_compte_id);
CREATE INDEX idx_demandes_statut ON public.demandes_admission (statut_admission);
CREATE INDEX idx_demandes_date ON public.demandes_admission (date_demande DESC);

-- 3.7 `public.messages` (Messagerie privée Parents <-> Secrétariat)
CREATE TABLE public.messages (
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

CREATE INDEX idx_messages_parent_id ON public.messages (parent_id);
CREATE INDEX idx_messages_demande_id ON public.messages (demande_id);
CREATE INDEX idx_messages_created_at ON public.messages (created_at DESC);

-- 3.8 `public.tarifs_scolarite` (Grille tarifaire officielle par année & niveau)
CREATE TABLE public.tarifs_scolarite (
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

CREATE TRIGGER trg_tarifs_updated_at
    BEFORE UPDATE ON public.tarifs_scolarite
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- 3.9 `public.journal_activites` (Journal d'audit immuable)
CREATE TABLE public.journal_activites (
    id text PRIMARY KEY,
    date_action timestamptz NOT NULL DEFAULT now(),
    type_action text NOT NULL,
    auteur text NOT NULL,
    description text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    niveau_gravite text NOT NULL DEFAULT 'INFO' CHECK (niveau_gravite IN ('INFO', 'AVERTISSEMENT', 'CRITIQUE'))
);

CREATE INDEX idx_journal_date ON public.journal_activites (date_action DESC);

-- 3.10 `public.ai_instructions` (Annonces & consignes du secrétariat)
CREATE TABLE public.ai_instructions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    categorie text NOT NULL DEFAULT 'INFO' CHECK (categorie IN ('TARIF', 'PROGRAMME', 'PROCEDURE', 'URGENT', 'INFO')),
    titre text NOT NULL,
    contenu text NOT NULL,
    auteur text NOT NULL DEFAULT 'Secrétariat',
    est_actif boolean NOT NULL DEFAULT true,
    date_creation timestamptz NOT NULL DEFAULT now(),
    date_modification timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_ai_instructions_date_modification
    BEFORE UPDATE ON public.ai_instructions
    FOR EACH ROW
    EXECUTE FUNCTION public.set_date_modification();

-- ----------------------------------------------------------------------------
-- 4. FONCTIONS DE CONTRÔLE D'ACCÈS (RLS)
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
-- 5. FONCTIONS RPC ATOMIQUES (WEBHOOK FEDAPAY, GUICHET, RATTACHEMENT PARENT)
-- ----------------------------------------------------------------------------

-- 5.1 Validation serveur FedaPay (Edge Function via service_role uniquement)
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
SET search_path = public, extensions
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
        eleve_id, montant, reference_fedapay, reference_quittance,
        statut, statut_paiement, annee_scolaire, parent_compte_id,
        eleve_matricule, nom_eleve, classe_eleve,
        montant_scolarite, montant_don, mode_paiement, encaisse_par,
        nom_payeur, telephone_payeur, observations, verified_by_webhook
    )
    VALUES (
        v_eleve.id, p_montant, trim(p_reference_fedapay), v_recu_num,
        'approved', 'SUCCES', COALESCE(v_eleve.annee_scolaire, '2027-2028'), v_eleve.parent_compte_id,
        v_eleve.matricule, v_eleve.nom_complet, v_eleve.classe,
        p_montant, 0, 'FEDAPAY', 'PARENT_EN_LIGNE',
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_telephone_payeur), ''), v_eleve.telephone_parent),
        COALESCE(p_observations, 'Paiement en ligne vérifié par webhook FedaPay'), true
    )
    RETURNING * INTO v_payment;

    INSERT INTO public.recus (
        numero_recu, paiement_id, eleve_id, parent_compte_id,
        eleve_matricule, nom_eleve, classe_eleve, annee_scolaire,
        montant_total, montant_scolarite, montant_don, solde_restant_apres,
        mode_paiement, nom_payeur, nom_agent, hash_verification
    )
    VALUES (
        v_recu_num, v_payment.id, v_eleve.id, v_eleve.parent_compte_id,
        v_eleve.matricule, v_eleve.nom_complet, v_eleve.classe, COALESCE(v_eleve.annee_scolaire, '2027-2028'),
        p_montant, p_montant, 0, v_remaining,
        'FEDAPAY', COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        'Webhook FedaPay',
        encode(digest(v_recu_num || '|' || v_eleve.matricule || '|' || p_montant::text, 'sha256'), 'hex')
    )
    ON CONFLICT (paiement_id) DO NOTHING;

    UPDATE public.eleves
    SET montant_deja_paye = v_new_paid
    WHERE id = v_eleve.id;

    IF v_eleve.parent_compte_id IS NOT NULL THEN
        INSERT INTO public.messages (parent_id, paiement_id, categorie, expediteur, sujet, contenu)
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

-- 5.2 Encaissement au guichet espèces (réservé aux administrateurs actifs)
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
SET search_path = public, extensions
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
        eleve_id, montant, reference_fedapay, reference_quittance,
        statut, statut_paiement, annee_scolaire, parent_compte_id,
        eleve_matricule, nom_eleve, classe_eleve,
        montant_scolarite, montant_don, mode_paiement, encaisse_par,
        nom_payeur, telephone_payeur, nom_agent, observations, verified_by_webhook
    )
    VALUES (
        v_eleve.id, v_total, v_ref, v_ref,
        'approved', 'SUCCES', COALESCE(v_eleve.annee_scolaire, '2027-2028'), v_eleve.parent_compte_id,
        v_eleve.matricule, v_eleve.nom_complet, v_eleve.classe,
        v_scol, v_don, COALESCE(NULLIF(trim(p_mode), ''), 'ESPECES_GUICHET'), 'SECRETAIRE_GUICHET',
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_telephone_payeur), ''), v_eleve.telephone_parent),
        COALESCE(NULLIF(trim(p_nom_agent), ''), 'Secrétariat'),
        p_observations, false
    )
    RETURNING * INTO v_payment;

    INSERT INTO public.recus (
        numero_recu, paiement_id, eleve_id, parent_compte_id,
        eleve_matricule, nom_eleve, classe_eleve, annee_scolaire,
        montant_total, montant_scolarite, montant_don, solde_restant_apres,
        mode_paiement, nom_payeur, nom_agent, hash_verification
    )
    VALUES (
        v_ref, v_payment.id, v_eleve.id, v_eleve.parent_compte_id,
        v_eleve.matricule, v_eleve.nom_complet, v_eleve.classe, COALESCE(v_eleve.annee_scolaire, '2027-2028'),
        v_total, v_scol, v_don, v_remaining,
        COALESCE(NULLIF(trim(p_mode), ''), 'ESPECES_GUICHET'),
        COALESCE(NULLIF(trim(p_nom_payeur), ''), v_eleve.nom_parent, v_eleve.nom_complet),
        COALESCE(NULLIF(trim(p_nom_agent), ''), 'Secrétariat'),
        encode(digest(v_ref || '|' || v_eleve.matricule || '|' || v_total::text, 'sha256'), 'hex')
    )
    ON CONFLICT (paiement_id) DO NOTHING;

    UPDATE public.eleves
    SET montant_deja_paye = v_new_paid,
        montant_don_total = COALESCE(montant_don_total, 0) + v_don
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

-- 5.3 Rattachement sécurisé d'un élève à un compte parent connecté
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
    SET parent_compte_id = auth.uid()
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

-- ----------------------------------------------------------------------------
-- 6. POLITIQUES ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------

-- staff_profiles
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff_select_self_or_admin" ON public.staff_profiles
    FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_active_admin());
CREATE POLICY "staff_insert_director" ON public.staff_profiles
    FOR INSERT TO authenticated WITH CHECK (public.is_director());
CREATE POLICY "staff_update_director" ON public.staff_profiles
    FOR UPDATE TO authenticated USING (public.is_director()) WITH CHECK (public.is_director());
CREATE POLICY "staff_delete_director" ON public.staff_profiles
    FOR DELETE TO authenticated USING (public.is_director());

-- parent_profiles
ALTER TABLE public.parent_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "parent_select_self_or_admin" ON public.parent_profiles
    FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_active_admin());
CREATE POLICY "parent_insert_self" ON public.parent_profiles
    FOR INSERT TO authenticated WITH CHECK (id = auth.uid());
CREATE POLICY "parent_update_self_or_admin" ON public.parent_profiles
    FOR UPDATE TO authenticated USING (id = auth.uid() OR public.is_active_admin()) WITH CHECK (id = auth.uid() OR public.is_active_admin());

-- eleves (lecture ouverte pour recherche FedaPay ; écriture STRICTEMENT admin)
ALTER TABLE public.eleves ENABLE ROW LEVEL SECURITY;
CREATE POLICY "eleves_select_public" ON public.eleves
    FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "eleves_insert_admin" ON public.eleves
    FOR INSERT TO authenticated WITH CHECK (public.is_active_admin() AND scolarite_totale >= 0 AND montant_deja_paye >= 0);
CREATE POLICY "eleves_update_admin" ON public.eleves
    FOR UPDATE TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin() AND scolarite_totale >= 0 AND montant_deja_paye >= 0);
CREATE POLICY "eleves_delete_admin" ON public.eleves
    FOR DELETE TO authenticated USING (public.is_active_admin());

-- paiements (lecture ouverte pour historique / QR ; écriture STRICTEMENT admin ou service_role webhook)
ALTER TABLE public.paiements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "paiements_select_public" ON public.paiements
    FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "paiements_insert_admin" ON public.paiements
    FOR INSERT TO authenticated WITH CHECK (public.is_active_admin() AND montant > 0 AND length(trim(reference_fedapay)) > 0);
CREATE POLICY "paiements_update_admin" ON public.paiements
    FOR UPDATE TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
CREATE POLICY "paiements_delete_director" ON public.paiements
    FOR DELETE TO authenticated USING (public.is_director());

-- recus (parent connecté = ses reçus uniquement ; admin = tout)
ALTER TABLE public.recus ENABLE ROW LEVEL SECURITY;
CREATE POLICY "recus_select_owner_or_admin" ON public.recus
    FOR SELECT TO authenticated USING (parent_compte_id = auth.uid() OR public.is_active_admin());
CREATE POLICY "recus_insert_admin" ON public.recus
    FOR INSERT TO authenticated WITH CHECK (public.is_active_admin());
CREATE POLICY "recus_update_admin" ON public.recus
    FOR UPDATE TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
CREATE POLICY "recus_delete_director" ON public.recus
    FOR DELETE TO authenticated USING (public.is_director());

-- demandes_admission (parent connecté = ses demandes uniquement ; admin = tout)
ALTER TABLE public.demandes_admission ENABLE ROW LEVEL SECURITY;
CREATE POLICY "demandes_select_owner_or_admin" ON public.demandes_admission
    FOR SELECT TO authenticated USING (parent_compte_id = auth.uid() OR public.is_active_admin());
CREATE POLICY "demandes_insert_owner_or_admin" ON public.demandes_admission
    FOR INSERT TO authenticated WITH CHECK (parent_compte_id = auth.uid() OR public.is_active_admin());
CREATE POLICY "demandes_update_admin" ON public.demandes_admission
    FOR UPDATE TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
CREATE POLICY "demandes_delete_admin" ON public.demandes_admission
    FOR DELETE TO authenticated USING (public.is_active_admin());

-- messages (parent connecté = ses messages uniquement ; admin = tout)
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "messages_select_owner_or_admin" ON public.messages
    FOR SELECT TO authenticated USING (parent_id = auth.uid() OR public.is_active_admin());
CREATE POLICY "messages_insert_owner_or_admin" ON public.messages
    FOR INSERT TO authenticated WITH CHECK ((parent_id = auth.uid() AND expediteur = 'PARENT') OR public.is_active_admin());
CREATE POLICY "messages_update_owner_or_admin" ON public.messages
    FOR UPDATE TO authenticated USING (parent_id = auth.uid() OR public.is_active_admin()) WITH CHECK (parent_id = auth.uid() OR public.is_active_admin());
CREATE POLICY "messages_delete_admin" ON public.messages
    FOR DELETE TO authenticated USING (public.is_active_admin());

-- tarifs_scolarite (lecture publique ; écriture admin)
ALTER TABLE public.tarifs_scolarite ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tarifs_select_public" ON public.tarifs_scolarite
    FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "tarifs_write_admin" ON public.tarifs_scolarite
    FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

-- journal_activites (audit immuable réservé aux admins)
ALTER TABLE public.journal_activites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit_select_admin" ON public.journal_activites
    FOR SELECT TO authenticated USING (public.is_active_admin());
CREATE POLICY "audit_insert_admin" ON public.journal_activites
    FOR INSERT TO authenticated WITH CHECK (public.is_active_admin());

-- ai_instructions (annonces actives publiques ; gestion admin)
ALTER TABLE public.ai_instructions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ai_select_active_or_admin" ON public.ai_instructions
    FOR SELECT TO anon, authenticated USING (est_actif = true OR public.is_active_admin());
CREATE POLICY "ai_write_admin" ON public.ai_instructions
    FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 7. BUCKET PRIVÉ SUPABASE STORAGE `documents`
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('documents', 'documents', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "documents_upload_authenticated" ON storage.objects;
DROP POLICY IF EXISTS "documents_read_owner_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "documents_delete_admin" ON storage.objects;

CREATE POLICY "documents_upload_authenticated" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'documents' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_active_admin()));

CREATE POLICY "documents_read_owner_or_admin" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'documents' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_active_admin()));

CREATE POLICY "documents_delete_admin" ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'documents' AND public.is_active_admin());

-- ----------------------------------------------------------------------------
-- 8. DONNÉES INITIALES : 16 TARIFS OFFICIELS 2027-2028 (ALIGNÉS SUR store.ts)
-- ----------------------------------------------------------------------------
INSERT INTO public.tarifs_scolarite (annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes)
VALUES
    ('2027-2028', '6ème',      160000, 25000, 15000),
    ('2027-2028', '5ème',      160000, 25000, 15000),
    ('2027-2028', '4ème',      175000, 25000, 15000),
    ('2027-2028', '3ème',      190000, 30000, 20000),
    ('2027-2028', '2nde A',    210000, 30000, 20000),
    ('2027-2028', '2nde C',    215000, 30000, 20000),
    ('2027-2028', '1ère A',    225000, 35000, 20000),
    ('2027-2028', '1ère D',    230000, 35000, 20000),
    ('2027-2028', 'Tle A',     250000, 40000, 25000),
    ('2027-2028', 'Tle D',     260000, 40000, 25000),
    ('2027-2028', 'BEP 1',     200000, 35000, 30000),
    ('2027-2028', 'BEP 2',     210000, 35000, 30000),
    ('2027-2028', 'Bac Pro 1', 230000, 40000, 35000),
    ('2027-2028', 'Bac Pro 2', 245000, 40000, 35000),
    ('2027-2028', 'C''',       255000, 40000, 35000),
    ('2027-2028', 'D''',       265000, 40000, 35000)
ON CONFLICT (annee_scolaire, niveau) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 9. RECHARGEMENT DU CACHE DE SCHÉMA POSTGREST
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
