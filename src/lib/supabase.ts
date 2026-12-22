import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface EleveRecord {
  id: string;
  matricule: string;
  nom_complet: string;
  classe: string;
  scolarite_totale: number;
  montant_deja_paye: number;
  telephone_parent: string;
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
  return raw.replace(/[,()%*\\]/g, '').trim().slice(0, 80);
}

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

  try {
    const { data, error } = await supabase
      .from('eleves')
      .select('id, matricule, nom_complet, classe, scolarite_totale, montant_deja_paye, telephone_parent')
      .or(`matricule.ilike.%${term}%,nom_complet.ilike.%${term}%`)
      .order('nom_complet', { ascending: true })
      .limit(25);

    if (error) {
      return { data: [], error: error.message };
    }

    return { data: (data as EleveRecord[]) || [] };
  } catch (err) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Erreur réseau lors de la recherche.',
    };
  }
}

export async function getEleveById(id: string): Promise<{ data: EleveRecord | null; error?: string }> {
  try {
    const client = requireClient();
    const { data, error } = await client
      .from('eleves')
      .select('id, matricule, nom_complet, classe, scolarite_totale, montant_deja_paye, telephone_parent')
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

