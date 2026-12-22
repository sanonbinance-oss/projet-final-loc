-- ============================================================================
-- SCHEMA INITIAL SUPABASE — EDUPAY SCOLARITÉ (TABLES `eleves` & `paiements`)
-- IMPORTANT : Après avoir exécuté ce script initial, exécutez impérativement
-- `supabase_production_migration.sql` pour activer Supabase Auth, les
-- politiques RLS durcies et le webhook FedaPay serveur.
-- ============================================================================

-- Extension requise pour gen_random_uuid() (déjà active par défaut sur Supabase)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TABLE `eleves`
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.eleves (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    matricule text UNIQUE NOT NULL,
    nom_complet text NOT NULL,
    classe text NOT NULL,
    scolarite_totale integer NOT NULL CHECK (scolarite_totale >= 0),
    montant_deja_paye integer NOT NULL DEFAULT 0 CHECK (montant_deja_paye >= 0),
    telephone_parent text NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eleves_matricule ON public.eleves (matricule);
CREATE INDEX IF NOT EXISTS idx_eleves_nom_complet ON public.eleves (nom_complet);
CREATE INDEX IF NOT EXISTS idx_eleves_classe ON public.eleves (classe);

-- ----------------------------------------------------------------------------
-- 2. TABLE `paiements`
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.paiements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    eleve_id uuid NOT NULL REFERENCES public.eleves(id) ON DELETE CASCADE,
    montant integer NOT NULL CHECK (montant > 0),
    reference_fedapay text UNIQUE NOT NULL,
    statut text NOT NULL DEFAULT 'approved',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paiements_eleve_id ON public.paiements (eleve_id);
CREATE INDEX IF NOT EXISTS idx_paiements_created_at ON public.paiements (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paiements_reference ON public.paiements (reference_fedapay);

-- ----------------------------------------------------------------------------
-- 3. POLITIQUES ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.eleves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paiements ENABLE ROW LEVEL SECURITY;

-- Lecture des élèves (recherche par matricule ou nom)
DROP POLICY IF EXISTS "Lecture eleves" ON public.eleves;
CREATE POLICY "Lecture eleves"
    ON public.eleves
    FOR SELECT
    TO anon, authenticated
    USING (true);

-- Ajout d'élèves (espace administration / import CSV)
DROP POLICY IF EXISTS "Ajout eleves" ON public.eleves;
CREATE POLICY "Ajout eleves"
    ON public.eleves
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (scolarite_totale >= 0 AND montant_deja_paye >= 0);

-- Mise à jour du montant payé (et gestion admin)
DROP POLICY IF EXISTS "Mise a jour eleves" ON public.eleves;
CREATE POLICY "Mise a jour eleves"
    ON public.eleves
    FOR UPDATE
    TO anon, authenticated
    USING (true)
    WITH CHECK (scolarite_totale >= 0 AND montant_deja_paye >= 0);

-- Suppression d'élèves (espace administration)
DROP POLICY IF EXISTS "Suppression eleves" ON public.eleves;
CREATE POLICY "Suppression eleves"
    ON public.eleves
    FOR DELETE
    TO anon, authenticated
    USING (true);

-- Lecture de l'historique des paiements
DROP POLICY IF EXISTS "Lecture paiements" ON public.paiements;
CREATE POLICY "Lecture paiements"
    ON public.paiements
    FOR SELECT
    TO anon, authenticated
    USING (true);

-- Enregistrement d'un nouveau paiement FedaPay validé
DROP POLICY IF EXISTS "Enregistrement paiements" ON public.paiements;
CREATE POLICY "Enregistrement paiements"
    ON public.paiements
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (montant > 0 AND length(trim(reference_fedapay)) > 0);

-- ----------------------------------------------------------------------------
-- 4. DONNÉES D'EXEMPLE (OPTIONNEL — DÉCOMMENTER POUR TESTER IMMÉDIATEMENT)
-- ----------------------------------------------------------------------------
-- INSERT INTO public.eleves (matricule, nom_complet, classe, scolarite_totale, montant_deja_paye, telephone_parent)
-- VALUES
--     ('EDU-27-0001', 'OUEDRAOGO Abdoul Kader', '6ème', 200000, 50000, '70123456'),
--     ('EDU-27-0002', 'KABORE Fatimata', '3ème', 240000, 0, '78445566'),
--     ('EDU-27-0003', 'TRAORE Amadou', 'Tle D', 325000, 150000, '76998877')
-- ON CONFLICT (matricule) DO NOTHING;
