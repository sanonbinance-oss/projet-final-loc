import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface EleveRecord {
  id: string;
  matricule: string;
  nom_complet: string;
  nom?: string | null;
  prenom?: string | null;
  classe: string;
  annee_scolaire?: string | null;
  classe_precedente?: string | null;
  statut_fin_annee?: 'PASSANT' | 'REDOUBLANT' | null;
  statut_reinscription?: 'EN_ATTENTE_REINSCRIPTION' | 'REINSCRIT' | null;
  moyenne_annuelle?: number | null;
  nom_parent?: string | null;
  scolarite_totale: number;
  montant_deja_paye: number;
  telephone_parent: string;
  parent_compte_id?: string | null;
}

export interface TarifRecord {
  id: string;
  annee_scolaire: string;
  niveau: string;
  montant_scolarite: number;
  frais_inscription: number;
  frais_annexes: number;
  total_exigible: number;
}

export interface PaiementRecord {
  id: string;
  eleve_id: string;
  montant: number;
  reference_fedapay: string;
  statut: string;
  created_at: string;
}

export interface PaiementWithEleveRecord extends PaiementRecord {
  eleves?: Pick<
    EleveRecord,
    'matricule' | 'nom_complet' | 'classe' | 'telephone_parent' | 'scolarite_totale' | 'montant_deja_paye'
  > | null;
}

export interface NewEleveInput {
  matricule: string;
  nom_complet: string;
  classe: string;
  scolarite_totale: number;
  montant_deja_paye?: number;
  telephone_parent: string;
}

function cleanEnvValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname) &&
      !parsed.hostname.includes(' ')
    );
  } catch {
    return false;
  }
}

const rawSupabaseUrl = cleanEnvValue(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);
const hasValidSupabaseUrl = isValidHttpUrl(rawSupabaseUrl);

let createdClient: SupabaseClient | null = null;
if (hasValidSupabaseUrl && supabaseAnonKey) {
  try {
    createdClient = createClient(rawSupabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  } catch (err) {
    console.warn('[Supabase] Impossible d’initialiser le client Supabase :', err);
    createdClient = null;
  }
} else if (!rawSupabaseUrl && !supabaseAnonKey) {
  console.warn(
    '[Supabase] Configuration manquante : veuillez définir VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans votre fichier .env (ou dans les variables d’environnement Vercel).'
  );
} else if (!hasValidSupabaseUrl) {
  console.warn(
    `[Supabase] VITE_SUPABASE_URL invalide (« ${rawSupabaseUrl || 'vide'} ») : fournissez une URL HTTP/HTTPS complète (ex. https://votre-projet.supabase.co).`
  );
} else {
  console.warn(
    '[Supabase] VITE_SUPABASE_ANON_KEY manquante : ajoutez la clé publique anon dans vos variables d’environnement.'
  );
}

export const supabase: SupabaseClient | null = createdClient;
export const isSupabaseConfigured = Boolean(createdClient);

function requireClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase n’est pas configuré. Ajoutez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans les variables d’environnement.'
    );
  }
  return supabase;
}

/**
 * Nettoie la saisie avant de l'injecter dans un filtre PostgREST `.or(...)`
 * afin d'éviter toute altération de la requête.
 */
function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function normalizeForMatch(raw: string | null | undefined): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeClassLabel(raw: string | null | undefined): string {
  return normalizeForMatch(raw)
    .replace(/\b6(?:eme|e)\b/g, '6eme')
    .replace(/\b5(?:eme|e)\b/g, '5eme')
    .replace(/\b4(?:eme|e)\b/g, '4eme')
    .replace(/\b3(?:eme|e)\b/g, '3eme')
    .replace(/\b2(?:nde|nd|de)\b/g, '2nde')
    .replace(/\b1(?:ere|re|er)\b/g, '1ere')
    .replace(/\b(?:terminale|term|tle)\b/g, 'tle');
}

const ELEVE_SELECT_COLS =
  'id, matricule, nom_complet, nom, prenom, classe, annee_scolaire, classe_precedente, statut_fin_annee, statut_reinscription, moyenne_annuelle, nom_parent, scolarite_totale, montant_deja_paye, telephone_parent, parent_compte_id';

export async function searchEleves(query: string): Promise<{ data: EleveRecord[]; error?: string }> {
  if (!supabase) {
    return {
      data: [],
      error: 'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY manquantes.',
    };
  }

  const term = sanitizeSearchTerm(query);
  if (!term) {
    return { data: [] };
  }

  const tokens = term.split(' ').filter((t) => t.length >= 2);
  const orFilters: string[] = [
    `matricule.ilike.%${term}%`,
    `nom_complet.ilike.%${term}%`,
    `nom.ilike.%${term}%`,
    `prenom.ilike.%${term}%`,
  ];

  // Ajoute aussi chaque mot séparément afin de retrouver les noms inversés ("Prénom Nom")
  if (tokens.length > 1) {
    for (const tk of tokens.slice(0, 4)) {
      orFilters.push(
        `nom_complet.ilike.%${tk}%`,
        `nom.ilike.%${tk}%`,
        `prenom.ilike.%${tk}%`,
        `matricule.ilike.%${tk}%`
      );
    }
  }

  try {
    const { data, error } = await supabase
      .from('eleves')
      .select(ELEVE_SELECT_COLS)
      .or(orFilters.join(','))
      .order('nom_complet', { ascending: true })
      .limit(50);

    if (error) {
      return { data: [], error: error.message };
    }

    const rows = (data as EleveRecord[]) || [];
    if (tokens.length <= 1) {
      return { data: rows.slice(0, 25) };
    }

    // Quand plusieurs mots sont saisis, privilégie ceux qui contiennent TOUS les mots (sans ordre imposé)
    const normTokens = tokens.map(normalizeForMatch);
    const exactAll = rows.filter((el) => {
      const hay = normalizeForMatch(`${el.matricule} ${el.nom_complet} ${el.nom || ''} ${el.prenom || ''}`);
      return normTokens.every((tk) => hay.includes(tk));
    });

    return { data: (exactAll.length > 0 ? exactAll : rows).slice(0, 25) };
  } catch (err) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Erreur réseau lors de la recherche.',
    };
  }
}

export async function getEleveByMatricule(
  matricule: string
): Promise<{ data: EleveRecord | null; error?: string }> {
  if (!supabase) {
    return { data: null, error: 'Supabase non configuré.' };
  }
  const clean = matricule.trim();
  if (!clean) return { data: null };
  try {
    const { data, error } = await supabase
      .from('eleves')
      .select(ELEVE_SELECT_COLS)
      .ilike('matricule', clean)
      .maybeSingle();

    if (error) {
      return { data: null, error: error.message };
    }
    return { data: (data as EleveRecord | null) ?? null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Erreur lors de la recherche par matricule.',
    };
  }
}

export async function getTarifForClasseFromSupabase(
  classe: string,
  anneeScolaire: string = '2027-2028'
): Promise<{ data: TarifRecord | null; error?: string }> {
  if (!supabase) {
    return { data: null, error: 'Supabase non configuré.' };
  }
  const target = normalizeClassLabel(classe);
  if (!target) return { data: null };

  try {
    const { data, error } = await supabase
      .from('tarifs_scolarite')
      .select('id, annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes, total_exigible')
      .eq('annee_scolaire', anneeScolaire);

    if (error) {
      return { data: null, error: error.message };
    }

    let rows = (data as TarifRecord[]) || [];
    // Si aucun tarif pour l'année demandée, repli sur l'ensemble des tarifs existants
    if (rows.length === 0) {
      const fallback = await supabase
        .from('tarifs_scolarite')
        .select('id, annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes, total_exigible');
      if (!fallback.error && fallback.data) {
        rows = fallback.data as TarifRecord[];
      }
    }

    const toTarif = (r: TarifRecord): TarifRecord => ({
      ...r,
      montant_scolarite: Number(r.montant_scolarite) || 0,
      frais_inscription: Number(r.frais_inscription) || 0,
      frais_annexes: Number(r.frais_annexes) || 0,
      total_exigible:
        Number(r.total_exigible) ||
        (Number(r.montant_scolarite) || 0) +
          (Number(r.frais_inscription) || 0) +
          (Number(r.frais_annexes) || 0),
    });

    const exact = rows.find((r) => normalizeClassLabel(r.niveau) === target);
    if (exact) return { data: toTarif(exact) };

    const prefix = rows.find((r) => target.startsWith(normalizeClassLabel(r.niveau)));
    if (prefix) return { data: toTarif(prefix) };

    return { data: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Erreur chargement du tarif officiel.',
    };
  }
}

export async function listAllTarifsFromSupabase(
  anneeScolaire?: string
): Promise<{ data: TarifRecord[]; error?: string }> {
  if (!supabase) {
    return { data: [], error: 'Supabase non configuré.' };
  }
  try {
    let query = supabase
      .from('tarifs_scolarite')
      .select('id, annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes, total_exigible')
      .order('niveau', { ascending: true });
    if (anneeScolaire) {
      query = query.eq('annee_scolaire', anneeScolaire);
    }
    const { data, error } = await query;
    if (error) {
      return { data: [], error: error.message };
    }
    let rows = (data as TarifRecord[]) || [];
    if (rows.length === 0 && anneeScolaire) {
      const fallback = await supabase
        .from('tarifs_scolarite')
        .select('id, annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes, total_exigible')
        .order('niveau', { ascending: true });
      if (!fallback.error && fallback.data) {
        rows = fallback.data as TarifRecord[];
      }
    }
    return {
      data: rows.map((r) => ({
        ...r,
        montant_scolarite: Number(r.montant_scolarite) || 0,
        frais_inscription: Number(r.frais_inscription) || 0,
        frais_annexes: Number(r.frais_annexes) || 0,
        total_exigible:
          Number(r.total_exigible) ||
          (Number(r.montant_scolarite) || 0) +
            (Number(r.frais_inscription) || 0) +
            (Number(r.frais_annexes) || 0),
      })),
    };
  } catch (err) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Erreur chargement de la grille tarifaire.',
    };
  }
}

export interface ReinscriptionImportRow {
  matricule: string;
  nom: string;
  prenom: string;
  classe: string;
  classe_precedente?: string | null;
  statut_fin_annee: 'PASSANT' | 'REDOUBLANT';
  moyenne_annuelle?: number | null;
  telephone_parent: string;
  nom_parent?: string | null;
  annee_scolaire: string;
  scolarite_totale: number;
}

export async function importReinscriptionElevesToSupabase(
  rows: ReinscriptionImportRow[]
): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!supabase) {
    return { ok: false, count: 0, error: 'Supabase non configuré.' };
  }
  if (rows.length === 0) {
    return { ok: false, count: 0, error: 'Aucune ligne valide à enregistrer.' };
  }

  try {
    const nowIso = new Date().toISOString();
    const today = nowIso.split('T')[0];
    const payload = rows.map((r) => ({
      matricule: r.matricule.trim().toUpperCase(),
      nom: r.nom.trim().toUpperCase(),
      prenom: r.prenom.trim(),
      nom_complet: `${r.nom.trim().toUpperCase()} ${r.prenom.trim()}`.trim(),
      classe: r.classe.trim(),
      classe_precedente: r.classe_precedente?.trim() || null,
      statut_fin_annee: r.statut_fin_annee,
      statut_reinscription: 'EN_ATTENTE_REINSCRIPTION',
      decision_bulletin: r.statut_fin_annee === 'REDOUBLANT' ? 'REDOUBLEMENT' : 'PASSAGE',
      moyenne_annuelle:
        r.moyenne_annuelle !== null && r.moyenne_annuelle !== undefined && Number.isFinite(r.moyenne_annuelle)
          ? Math.round(Math.min(20, Math.max(0, r.moyenne_annuelle)) * 100) / 100
          : null,
      annee_scolaire: r.annee_scolaire,
      scolarite_totale: Math.max(0, Math.round(r.scolarite_totale)),
      montant_deja_paye: 0,
      montant_don_total: 0,
      telephone_parent: r.telephone_parent.trim(),
      nom_parent: r.nom_parent?.trim() || null,
      statut_inscription: 'inscrit',
      date_inscription: today,
      date_modification: nowIso,
    }));

    // Enregistrement par lots de 100 pour éviter les limites de requête
    const chunkSize = 100;
    for (let i = 0; i < payload.length; i += chunkSize) {
      const chunk = payload.slice(i, i + chunkSize);
      const { error } = await supabase.from('eleves').upsert(chunk, { onConflict: 'matricule' });
      if (error) {
        return { ok: false, count: i, error: error.message };
      }
    }

    return { ok: true, count: payload.length };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : "Erreur lors de l'import massif Supabase.",
    };
  }
}

export async function getPendingBulletinRequestForEleve(
  eleveId: string,
  matricule: string
): Promise<{
  data: { id: string; date_demande: string; bulletin_nom_fichier?: string | null; statut_admission: string } | null;
  error?: string;
}> {
  if (!supabase) return { data: null };
  try {
    const { data, error } = await supabase
      .from('demandes_admission')
      .select('id, date_demande, bulletin_nom_fichier, statut_admission')
      .or(`eleve_id.eq.${eleveId},matricule_attribue.ilike.${sanitizeSearchTerm(matricule)}`)
      .eq('statut_admission', 'EN_ATTENTE')
      .order('date_demande', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error && /eleve_id/i.test(error.message)) {
      const fallback = await supabase
        .from('demandes_admission')
        .select('id, date_demande, bulletin_nom_fichier, statut_admission')
        .ilike('matricule_attribue', sanitizeSearchTerm(matricule))
        .eq('statut_admission', 'EN_ATTENTE')
        .order('date_demande', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallback.error) return { data: null, error: fallback.error.message };
      return { data: fallback.data || null };
    }
    if (error) return { data: null, error: error.message };
    return { data: data || null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Erreur vérification du dossier.',
    };
  }
}

export async function getEleveById(id: string): Promise<{ data: EleveRecord | null; error?: string }> {
  try {
    const client = requireClient();
    const { data, error } = await client
      .from('eleves')
      .select(ELEVE_SELECT_COLS)
      .eq('id', id)
      .single();

    if (error) {
      return { data: null, error: error.message };
    }
    return { data: data as EleveRecord };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Erreur lors du chargement de l’élève.',
    };
  }
}

export async function listAllEleves(): Promise<{ data: EleveRecord[]; error?: string }> {
  if (!supabase) {
    return {
      data: [],
      error: 'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY manquantes.',
    };
  }

  try {
    const { data, error } = await supabase
      .from('eleves')
      .select('id, matricule, nom_complet, classe, scolarite_totale, montant_deja_paye, telephone_parent')
      .order('classe', { ascending: true })
      .order('nom_complet', { ascending: true });

    if (error) {
      return { data: [], error: error.message };
    }
    return { data: (data as EleveRecord[]) || [] };
  } catch (err) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Erreur réseau lors du chargement des élèves.',
    };
  }
}

export async function createEleve(
  input: NewEleveInput
): Promise<{ data: EleveRecord | null; error?: string }> {
  try {
    const client = requireClient();
    const scolariteTotale = Math.max(0, Math.round(Number(input.scolarite_totale) || 0));
    const montantDejaPaye = Math.max(0, Math.round(Number(input.montant_deja_paye) || 0));

    const payload = {
      matricule: input.matricule.trim().toUpperCase(),
      nom_complet: input.nom_complet.trim(),
      classe: input.classe.trim(),
      scolarite_totale: scolariteTotale,
      montant_deja_paye: Math.min(montantDejaPaye, scolariteTotale),
      telephone_parent: input.telephone_parent.trim(),
    };

    const { data, error } = await client
      .from('eleves')
      .insert(payload)
      .select('id, matricule, nom_complet, classe, scolarite_totale, montant_deja_paye, telephone_parent')
      .single();

    if (error) {
      return { data: null, error: error.message };
    }
    return { data: data as EleveRecord };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Impossible d’ajouter l’élève.',
    };
  }
}

export async function importElevesBatch(
  rows: NewEleveInput[]
): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const client = requireClient();
    const cleaned = rows
      .filter((r) => r.matricule?.trim() && r.nom_complet?.trim() && r.classe?.trim())
      .map((r) => {
        const scolariteTotale = Math.max(0, Math.round(Number(r.scolarite_totale) || 0));
        const montantDejaPaye = Math.max(0, Math.round(Number(r.montant_deja_paye) || 0));
        return {
          matricule: r.matricule.trim().toUpperCase(),
          nom_complet: r.nom_complet.trim(),
          classe: r.classe.trim(),
          scolarite_totale: scolariteTotale,
          montant_deja_paye: Math.min(montantDejaPaye, scolariteTotale),
          telephone_parent: (r.telephone_parent || '').trim(),
        };
      });

    if (cleaned.length === 0) {
      return { ok: false, count: 0, error: 'Aucune ligne valide à importer.' };
    }

    const { error } = await client
      .from('eleves')
      .upsert(cleaned, { onConflict: 'matricule' });

    if (error) {
      return { ok: false, count: 0, error: error.message };
    }

    return { ok: true, count: cleaned.length };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : 'Erreur lors de l’importation Supabase.',
    };
  }
}

export async function removeEleveById(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const client = requireClient();
    const { error } = await client.from('eleves').delete().eq('id', id);
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Impossible de supprimer l’élève.',
    };
  }
}

export async function getPaiementsByEleve(
  eleveId: string
): Promise<{ data: PaiementRecord[]; error?: string }> {
  if (!supabase) {
    return { data: [], error: 'Supabase non configuré.' };
  }

  try {
    const { data, error } = await supabase
      .from('paiements')
      .select('id, eleve_id, montant, reference_fedapay, statut, created_at')
      .eq('eleve_id', eleveId)
      .order('created_at', { ascending: false });

    if (error) {
      return { data: [], error: error.message };
    }
    return { data: (data as PaiementRecord[]) || [] };
  } catch (err) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Erreur chargement de l’historique.',
    };
  }
}

export async function listAllPaiementsWithEleve(): Promise<{
  data: PaiementWithEleveRecord[];
  error?: string;
}> {
  if (!supabase) {
    return { data: [], error: 'Supabase non configuré.' };
  }

  try {
    const { data, error } = await supabase
      .from('paiements')
      .select(
        'id, eleve_id, montant, reference_fedapay, statut, created_at, eleves ( matricule, nom_complet, classe, telephone_parent, scolarite_totale, montant_deja_paye )'
      )
      .order('created_at', { ascending: false });

    if (error) {
      return { data: [], error: error.message };
    }
    return { data: ((data as unknown) as PaiementWithEleveRecord[]) || [] };
  } catch (err) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Erreur chargement des paiements.',
    };
  }
}

export async function getPaiementByReference(
  referenceFedapay: string
): Promise<{ data: PaiementRecord | null; error?: string }> {
  if (!supabase) {
    return { data: null, error: 'Supabase non configuré.' };
  }

  const ref = String(referenceFedapay || '').trim();
  if (!ref) {
    return { data: null, error: 'Référence manquante.' };
  }

  try {
    const { data, error } = await supabase
      .from('paiements')
      .select('id, eleve_id, montant, reference_fedapay, statut, created_at')
      .eq('reference_fedapay', ref)
      .maybeSingle();

    if (error) {
      return { data: null, error: error.message };
    }
    return { data: (data as PaiementRecord | null) ?? null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Erreur lors de la vérification du paiement.',
    };
  }
}

/**
 * Attend que la Supabase Edge Function (webhook FedaPay) vérifie la signature
 * et le statut auprès de FedaPay, puis enregistre officiellement le paiement
 * dans `paiements` et incrémente `eleves.montant_deja_paye`.
 */
export async function waitForWebhookPaymentConfirmation(params: {
  eleveId: string;
  referenceFedapay: string;
  maxAttempts?: number;
  intervalMs?: number;
}): Promise<{
  confirmed: boolean;
  eleve?: EleveRecord;
  paiement?: PaiementRecord;
  error?: string;
}> {
  const maxAttempts = params.maxAttempts ?? 15;
  const intervalMs = params.intervalMs ?? 2000;
  const ref = String(params.referenceFedapay || '').trim();

  if (!ref) {
    return { confirmed: false, error: 'Référence FedaPay manquante.' };
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const payRes = await getPaiementByReference(ref);
    if (payRes.data && String(payRes.data.statut).toLowerCase() === 'approved') {
      const eleveRes = await getEleveById(params.eleveId);
      return {
        confirmed: true,
        paiement: payRes.data,
        eleve: eleveRes.data ?? undefined,
      };
    }

    if (attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  return { confirmed: false };
}

/**
 * Conservé pour compatibilité : vérifie uniquement côté serveur (aucune écriture anonyme).
 * En production, l'insertion est effectuée exclusivement par la Edge Function `fedapay-webhook`.
 */
export async function recordFedapayPayment(params: {
  eleve: EleveRecord;
  montant: number;
  referenceFedapay: string;
}): Promise<{
  ok: boolean;
  pendingWebhook?: boolean;
  eleve?: EleveRecord;
  paiement?: PaiementRecord;
  error?: string;
}> {
  const result = await waitForWebhookPaymentConfirmation({
    eleveId: params.eleve.id,
    referenceFedapay: params.referenceFedapay,
  });

  if (result.confirmed && result.paiement) {
    return {
      ok: true,
      eleve: result.eleve ?? params.eleve,
      paiement: result.paiement,
    };
  }

  return {
    ok: false,
    pendingWebhook: true,
    error:
      'La transaction a été envoyée à FedaPay et attend la confirmation sécurisée du webhook serveur.',
  };
}

