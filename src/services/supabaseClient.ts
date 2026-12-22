import {
  AiInstruction,
  AiInstructionCategory,
  ParentAccount,
  ParentAccountSummary,
  ReceiptVerificationResult,
  StaffRole,
  StaffSession,
  StaffUser,
} from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export const VERCEL_DB_LABEL = 'Supabase (Auth + PostgreSQL + RLS)';
export const SUPABASE_PROJECT_ID = 'supabase-native';

// État de session en mémoire synchronisé avec Supabase Auth
let currentStaffSession: StaffSession | null = null;
let currentParentAccount: ParentAccount | null = null;
let activeAuthScope: 'parent' | 'staff' = 'parent';

export function setActiveAuthScope(scope: 'parent' | 'staff'): void {
  activeAuthScope = scope;
}

export function getActiveAuthScope(): 'parent' | 'staff' {
  return activeAuthScope;
}

export function setSecretaryToken(_token: string | null, session?: StaffSession | null): void {
  if (session !== undefined) {
    currentStaffSession = session;
  }
}

export function getSecretaryToken(): string | null {
  return currentStaffSession ? 'supabase-auth-session' : null;
}

export function getStaffSession(): StaffSession | null {
  return currentStaffSession;
}

export function clearSecretaryToken(): void {
  currentStaffSession = null;
}

export function setParentToken(_token: string | null, account?: ParentAccount | null): void {
  if (account !== undefined) {
    currentParentAccount = account;
  }
}

export function getParentToken(): string | null {
  return currentParentAccount ? 'supabase-auth-session' : null;
}

export function getParentAccount(): ParentAccount | null {
  return currentParentAccount;
}

export function clearParentToken(): void {
  currentParentAccount = null;
}

export interface SupabaseConnexionStatus {
  connecte: boolean;
  tablesExiste: boolean;
  configured?: boolean;
  envVarName?: string | null;
  message: string;
  codeErreur?: string;
  details?: string;
}

export interface SyncResult {
  ok: boolean;
  error?: string;
  code?: string;
  qrSignature?: string;
}

export interface FetchResult<T = any> {
  data: T[] | null;
  error?: string;
  code?: string;
}

export interface FetchAllCloudResult {
  ok: boolean;
  scope?: 'STAFF' | 'PARENT' | 'PUBLIC';
  notConfigured?: boolean;
  envVarName?: string | null;
  demandes?: any[];
  eleves?: any[];
  paiements?: any[];
  tarifs?: any[];
  auditLogs?: any[];
  error?: string;
}

function normalizePhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('226') && digits.length === 11) {
    return digits;
  }
  if (digits.length === 8) {
    return `226${digits}`;
  }
  return digits;
}

function parentIdentifierToAuthEmail(telephoneOrEmail: string): string {
  const trimmed = telephoneOrEmail.trim().toLowerCase();
  if (trimmed.includes('@')) return trimmed;
  const digits = normalizePhoneDigits(trimmed);
  return `tel-${digits}@parents.edupay.app`;
}

function mapAiInstructionRow(row: any): AiInstruction {
  return {
    id: String(row.id),
    categorie: (row.categorie || 'INFO') as AiInstructionCategory,
    titre: String(row.titre || ''),
    contenu: String(row.contenu || ''),
    auteur: String(row.auteur || 'Secrétariat'),
    estActif: Boolean(row.est_actif),
    dateCreation: String(row.date_creation || new Date().toISOString()),
    dateModification: String(row.date_modification || new Date().toISOString()),
  };
}

function cleanRecord(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (v === undefined) continue;
    if (typeof v === 'number' && Number.isNaN(v)) {
      out[k] = null;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function sanitizeSearchTerm(raw: string): string {
  return raw.replace(/[,()%*\\]/g, '').trim().slice(0, 80);
}

function ensureConfiguredMessage(): string {
  return 'Supabase non configuré : ajoutez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans Vercel.';
}

export class SupabaseSyncService {
  // ---------------------------------------------------------------------------
  // AUTHENTIFICATION ADMINISTRATEUR / SECRÉTARIAT (SUPABASE AUTH)
  // ---------------------------------------------------------------------------
  static async signInAdmin(
    email: string,
    password: string
  ): Promise<{ ok: boolean; author?: string; staffRole?: StaffRole; email?: string; error?: string }> {
    if (!supabase) {
      return { ok: false, error: ensureConfiguredMessage() };
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Veuillez saisir votre email et votre mot de passe.' };
    }

    try {
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (authErr || !authData.user) {
        return {
          ok: false,
          error:
            authErr?.message === 'Invalid login credentials'
              ? 'Email ou mot de passe incorrect.'
              : authErr?.message || 'Connexion refusée.',
        };
      }

      const { data: profile, error: profileErr } = await supabase
        .from('staff_profiles')
        .select('id, nom_complet, email, role, est_actif')
        .eq('id', authData.user.id)
        .maybeSingle();

      if (profileErr || !profile) {
        await supabase.auth.signOut();
        return {
          ok: false,
          error:
            "Ce compte n'est pas autorisé dans l'équipe administrative (profil absent de staff_profiles).",
        };
      }

      if (!profile.est_actif) {
        await supabase.auth.signOut();
        return {
          ok: false,
          error: 'Ce compte administrateur est désactivé. Contactez la Direction.',
        };
      }

      const session: StaffSession = {
        author: String(profile.nom_complet || cleanEmail),
        staffRole: (profile.role || 'SECRETAIRE') as StaffRole,
        email: String(profile.email || cleanEmail),
      };

      currentStaffSession = session;
      currentParentAccount = null;
      activeAuthScope = 'staff';

      // Mise à jour non bloquante de la date de dernière connexion
      void supabase
        .from('staff_profiles')
        .update({ date_derniere_connexion: new Date().toISOString() })
        .eq('id', authData.user.id);

      return { ok: true, ...session };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Erreur lors de la connexion administrateur.',
      };
    }
  }

  static async restoreAdminSession(): Promise<StaffSession | null> {
    if (!supabase) return null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) return null;

      const { data: profile } = await supabase
        .from('staff_profiles')
        .select('nom_complet, email, role, est_actif')
        .eq('id', user.id)
        .maybeSingle();

      if (!profile || !profile.est_actif) {
        return null;
      }

      const session: StaffSession = {
        author: String(profile.nom_complet || user.email || 'Administration'),
        staffRole: (profile.role || 'SECRETAIRE') as StaffRole,
        email: String(profile.email || user.email || ''),
      };
      currentStaffSession = session;
      return session;
    } catch {
      return null;
    }
  }

  static async signOutAdmin(): Promise<void> {
    clearSecretaryToken();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
  }

  static async verifySecretaryPin(
    password: string,
    email?: string
  ): Promise<{ ok: boolean; author?: string; staffRole?: StaffRole; error?: string }> {
    if (!email || !email.trim()) {
      return {
        ok: false,
        error: 'Veuillez saisir votre email administrateur Supabase Auth.',
      };
    }
    return this.signInAdmin(email, password);
  }

  static async listStaffAccounts(): Promise<{ ok: boolean; staff?: StaffUser[]; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    try {
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('id, nom_complet, email, role, telephone, est_actif, date_derniere_connexion, date_creation')
        .order('date_creation', { ascending: true });

      if (error) {
        return { ok: false, error: error.message };
      }

      const staff: StaffUser[] = (data || []).map((row: any) => ({
        id: String(row.id),
        nomComplet: String(row.nom_complet || ''),
        email: String(row.email || ''),
        role: (row.role || 'SECRETAIRE') as StaffRole,
        telephone: row.telephone || undefined,
        estActif: Boolean(row.est_actif),
        dateDerniereConnexion: row.date_derniere_connexion || null,
        dateCreation: String(row.date_creation || new Date().toISOString()),
      }));
      return { ok: true, staff };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur chargement équipe.' };
    }
  }

  static async createStaffAccount(_payload: {
    nomComplet: string;
    email: string;
    role: StaffRole;
    pin: string;
    telephone?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    return {
      ok: false,
      error:
        'Pour des raisons de sécurité, créez le nouvel utilisateur dans Supabase Dashboard > Authentication > Users, puis ajoutez sa ligne dans la table public.staff_profiles.',
    };
  }

  static async toggleStaffAccount(
    staffId: string | number,
    estActif: boolean
  ): Promise<{ ok: boolean; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    try {
      const { error } = await supabase
        .from('staff_profiles')
        .update({ est_actif: estActif })
        .eq('id', String(staffId));

      if (error) return { ok: false, error: error.message };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Modification impossible.' };
    }
  }

  static async updateOwnStaffPin(_currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    if (!newPassword || newPassword.length < 6) {
      return { ok: false, error: 'Le nouveau mot de passe doit contenir au moins 6 caractères.' };
    }
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Mise à jour impossible.' };
    }
  }

  static async resetStaffPin(_staffId: string | number, _newPin: string): Promise<{ ok: boolean; error?: string }> {
    return {
      ok: false,
      error:
        'Réinitialisez le mot de passe d’un agent depuis Supabase Dashboard > Authentication > Users (bouton Send password recovery).',
    };
  }

  // ---------------------------------------------------------------------------
  // AUTHENTIFICATION & ESPACE PRIVÉ PARENT (SUPABASE AUTH)
  // ---------------------------------------------------------------------------
  static async restoreParentSession(): Promise<ParentAccount | null> {
    if (!supabase) return null;
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) return null;

      // Ne pas confondre un compte staff avec un compte parent
      const { data: staffRow } = await supabase
        .from('staff_profiles')
        .select('id')
        .eq('id', user.id)
        .maybeSingle();
      if (staffRow) return null;

      const { data: profile } = await supabase
        .from('parent_profiles')
        .select('id, nom_complet, telephone, telephone_normalise, email')
        .eq('id', user.id)
        .maybeSingle();

      if (!profile) return null;

      const account: ParentAccount = {
        id: String(profile.id),
        nomComplet: String(profile.nom_complet || ''),
        telephone: String(profile.telephone || ''),
        telephoneNormalise: String(profile.telephone_normalise || ''),
        email: profile.email || undefined,
      };
      currentParentAccount = account;
      return account;
    } catch {
      return null;
    }
  }

  static async signOutParent(): Promise<void> {
    clearParentToken();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
  }

  static async registerParentAccount(payload: {
    nomComplet: string;
    telephone: string;
    email?: string;
    password: string;
  }): Promise<{ ok: boolean; parent?: ParentAccount; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };

    const telNorm = normalizePhoneDigits(payload.telephone);
    if (telNorm.length < 8) {
      return { ok: false, error: 'Veuillez saisir un numéro de téléphone valide (8 chiffres minimum).' };
    }
    if (!payload.password || payload.password.length < 6) {
      return { ok: false, error: 'Le mot de passe doit contenir au moins 6 caractères.' };
    }

    const authEmail = parentIdentifierToAuthEmail(payload.email?.trim() || payload.telephone);

    try {
      const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
        email: authEmail,
        password: payload.password,
        options: {
          data: {
            nom_complet: payload.nomComplet.trim(),
            telephone: payload.telephone.trim(),
          },
        },
      });

      if (signUpErr || !signUpData.user) {
        return {
          ok: false,
          error: signUpErr?.message || 'Impossible de créer le compte parent.',
        };
      }

      if (!signUpData.session) {
        return {
          ok: false,
          error:
            'Compte créé ! Vérifiez votre adresse email pour confirmer votre inscription (ou désactivez "Confirm email" dans Supabase Authentication).',
        };
      }

      const { error: profileErr } = await supabase.from('parent_profiles').upsert(
        {
          id: signUpData.user.id,
          nom_complet: payload.nomComplet.trim(),
          telephone: payload.telephone.trim(),
          telephone_normalise: telNorm,
          email: payload.email?.trim() || null,
          est_actif: true,
        },
        { onConflict: 'id' }
      );

      if (profileErr) {
        return { ok: false, error: profileErr.message };
      }

      const parent: ParentAccount = {
        id: signUpData.user.id,
        nomComplet: payload.nomComplet.trim(),
        telephone: payload.telephone.trim(),
        telephoneNormalise: telNorm,
        email: payload.email?.trim() || undefined,
      };
      currentParentAccount = parent;
      activeAuthScope = 'parent';
      return { ok: true, parent };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur création compte.' };
    }
  }

  static async loginParentAccount(payload: {
    telephone: string;
    password: string;
  }): Promise<{ ok: boolean; parent?: ParentAccount; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };

    const authEmail = parentIdentifierToAuthEmail(payload.telephone);
    try {
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: payload.password,
      });

      if (authErr || !authData.user) {
        return { ok: false, error: 'Téléphone / email ou mot de passe incorrect.' };
      }

      const { data: profile } = await supabase
        .from('parent_profiles')
        .select('id, nom_complet, telephone, telephone_normalise, email')
        .eq('id', authData.user.id)
        .maybeSingle();

      const parent: ParentAccount = profile
        ? {
            id: String(profile.id),
            nomComplet: String(profile.nom_complet || ''),
            telephone: String(profile.telephone || payload.telephone.trim()),
            telephoneNormalise: String(profile.telephone_normalise || normalizePhoneDigits(payload.telephone)),
            email: profile.email || undefined,
          }
        : {
            id: authData.user.id,
            nomComplet: String(authData.user.user_metadata?.nom_complet || 'Parent'),
            telephone: String(authData.user.user_metadata?.telephone || payload.telephone.trim()),
            telephoneNormalise: normalizePhoneDigits(payload.telephone),
            email: authData.user.email || undefined,
          };

      currentParentAccount = parent;
      currentStaffSession = null;
      activeAuthScope = 'parent';
      return { ok: true, parent };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur de connexion.' };
    }
  }

  static async validateParentToken(expectedParentId?: string): Promise<{
    valid: boolean;
    parent?: ParentAccount;
    unauthorized?: boolean;
    networkError?: boolean;
    error?: string;
  }> {
    if (!supabase) {
      return { valid: false, networkError: true, error: ensureConfiguredMessage() };
    }

    try {
      const { data: userRes, error } = await supabase.auth.getUser();
      if (error || !userRes.user) {
        clearParentToken();
        return { valid: false, unauthorized: true, error: 'Session expirée. Veuillez vous reconnecter.' };
      }

      if (expectedParentId && userRes.user.id !== expectedParentId) {
        clearParentToken();
        return { valid: false, unauthorized: true, error: 'Session non concordante.' };
      }

      const restored = await this.restoreParentSession();
      if (!restored) {
        clearParentToken();
        return { valid: false, unauthorized: true, error: 'Profil parent introuvable.' };
      }
      return { valid: true, parent: restored };
    } catch (err) {
      return {
        valid: false,
        networkError: true,
        error: err instanceof Error ? err.message : 'Erreur réseau.',
      };
    }
  }

  static async linkChildToParentAccount(
    matricule: string,
    telephoneParent: string
  ): Promise<{ ok: boolean; studentName?: string; matricule?: string; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    try {
      const { data, error } = await supabase.rpc('rattacher_enfant_parent', {
        p_matricule: matricule.trim(),
        p_telephone_parent: telephoneParent.trim(),
      });
      if (error) return { ok: false, error: error.message };
      const res = data as { ok?: boolean; studentName?: string; matricule?: string; error?: string };
      if (res?.ok) {
        return { ok: true, studentName: res.studentName, matricule: res.matricule };
      }
      return { ok: false, error: res?.error || 'Impossible de rattacher cet élève.' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur réseau.' };
    }
  }

  static async parentReenrollStudent(_payload: {
    studentId: string;
    targetClass: string;
    nomParent: string;
    telephoneParent: string;
    anneeScolaire?: string;
  }): Promise<{ ok: boolean; scolariteTotale?: number; error?: string }> {
    return {
      ok: false,
      error:
        'La réinscription est validée par le Secrétariat depuis son espace sécurisé. Déposez votre demande ou présentez-vous au guichet.',
    };
  }

  // ---------------------------------------------------------------------------
  // VÉRIFICATION QR D'UNE QUITTANCE (SUPABASE)
  // ---------------------------------------------------------------------------
  static async verifyReceiptQr(
    ref: string,
    _sig?: string
  ): Promise<{ ok: boolean; result?: ReceiptVerificationResult; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const cleanRef = sanitizeSearchTerm(ref);
    if (!cleanRef) return { ok: false, error: 'Référence de reçu vide.' };

    try {
      const { data, error } = await supabase
        .from('paiements')
        .select(
          'id, reference_fedapay, reference_quittance, annee_scolaire, eleve_matricule, nom_eleve, classe_eleve, montant, montant_scolarite, montant_don, mode_paiement, encaisse_par, statut, statut_paiement, nom_agent, created_at, verified_by_webhook, eleves ( matricule, nom_complet, classe )'
        )
        .or(`reference_fedapay.eq.${cleanRef},reference_quittance.eq.${cleanRef}`)
        .maybeSingle();

      if (error) return { ok: false, error: error.message };
      if (!data) {
        return {
          ok: true,
          result: { found: false, authentic: false, signatureValid: false, receipt: null },
        };
      }

      const row = data as any;
      const isApproved =
        String(row.statut || '').toLowerCase() === 'approved' || row.statut_paiement === 'SUCCES';
      const montant = Number(row.montant) || 0;

      return {
        ok: true,
        result: {
          found: true,
          authentic: isApproved,
          signatureValid: Boolean(row.verified_by_webhook) || row.encaisse_par === 'SECRETAIRE_GUICHET',
          receipt: {
            reference: String(row.reference_quittance || row.reference_fedapay),
            anneeScolaire: String(row.annee_scolaire || '2027-2028'),
            studentMatricule: String(row.eleve_matricule || row.eleves?.matricule || ''),
            studentNom: String(row.nom_eleve || row.eleves?.nom_complet || ''),
            studentClasse: String(row.classe_eleve || row.eleves?.classe || ''),
            montant,
            montantScolarite: Number(row.montant_scolarite ?? montant) || 0,
            montantDon: Number(row.montant_don) || 0,
            mode: (row.mode_paiement || 'FEDAPAY') as any,
            encaissePar: String(row.encaisse_par || 'PARENT_EN_LIGNE'),
            statut: isApproved ? 'SUCCES' : 'EN_ATTENTE_VERIFICATION',
            agentNom: String(row.nom_agent || (row.verified_by_webhook ? 'Webhook FedaPay' : 'Secrétariat')),
            date: String(row.created_at || new Date().toISOString()),
          },
        },
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur vérification reçu.' };
    }
  }

  // ---------------------------------------------------------------------------
  // CONNEXION & SYNCHRONISATION SUPABASE
  // ---------------------------------------------------------------------------
  static async testerConnexion(): Promise<SupabaseConnexionStatus> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        connecte: false,
        tablesExiste: false,
        configured: false,
        envVarName: 'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY',
        message: ensureConfiguredMessage(),
      };
    }

    try {
      const { error: elevesErr } = await supabase.from('eleves').select('id').limit(1);
      if (elevesErr) {
        return {
          connecte: true,
          tablesExiste: false,
          configured: true,
          message: `Connexion établie, mais la table eleves n'est pas prête : ${elevesErr.message}`,
          details: elevesErr.message,
        };
      }

      const { error: tarifsErr } = await supabase.from('tarifs_scolarite').select('id').limit(1);
      if (tarifsErr) {
        return {
          connecte: true,
          tablesExiste: false,
          configured: true,
          message:
            'Tables de base présentes. Exécutez supabase_production_migration.sql dans Supabase SQL Editor pour activer les tables complètes et les politiques RLS durcies.',
          details: tarifsErr.message,
        };
      }

      return {
        connecte: true,
        tablesExiste: true,
        configured: true,
        message: 'Supabase connecté avec Auth, PostgreSQL et politiques RLS actifs.',
      };
    } catch (err) {
      return {
        connecte: false,
        tablesExiste: false,
        configured: true,
        message: err instanceof Error ? err.message : 'Erreur de connexion Supabase.',
      };
    }
  }

  static async initialiserTables(): Promise<SyncResult & { message?: string }> {
    return {
      ok: false,
      error:
        'Exécutez le fichier supabase_production_migration.sql dans Supabase Dashboard > SQL Editor pour créer/mettre à jour les tables et politiques RLS.',
    };
  }

  static async fetchAllFromCloud(anneeScolaire: string = '2027-2028'): Promise<FetchAllCloudResult> {
    if (!supabase) {
      return {
        ok: false,
        notConfigured: true,
        envVarName: 'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY',
        error: ensureConfiguredMessage(),
      };
    }

    try {
      // 1. Tarifs publics
      const { data: tarifsData } = await supabase
        .from('tarifs_scolarite')
        .select('*')
        .eq('annee_scolaire', anneeScolaire);

      const scope: 'STAFF' | 'PARENT' | 'PUBLIC' =
        activeAuthScope === 'staff' && currentStaffSession
          ? 'STAFF'
          : currentParentAccount
          ? 'PARENT'
          : 'PUBLIC';

      if (scope === 'PUBLIC') {
        return {
          ok: true,
          scope: 'PUBLIC',
          tarifs: tarifsData || [],
          demandes: [],
          eleves: [],
          paiements: [],
          auditLogs: [],
        };
      }

      if (scope === 'STAFF') {
        const [elevesRes, paiementsRes, demandesRes, auditRes] = await Promise.all([
          supabase.from('eleves').select('*').order('classe', { ascending: true }),
          supabase.from('paiements').select('*').order('created_at', { ascending: false }),
          supabase.from('demandes_admission').select('*').order('date_demande', { ascending: false }),
          supabase
            .from('journal_activites')
            .select('*')
            .order('date_action', { ascending: false })
            .limit(300),
        ]);

        return {
          ok: true,
          scope: 'STAFF',
          tarifs: tarifsData || [],
          eleves: elevesRes.data || [],
          paiements: paiementsRes.data || [],
          demandes: demandesRes.data || [],
          auditLogs: auditRes.data || [],
        };
      }

      // Scope PARENT : ne récupère que ses propres enfants, demandes et paiements
      const parentId = currentParentAccount!.id;
      const [elevesRes, paiementsRes, demandesRes] = await Promise.all([
        supabase.from('eleves').select('*').eq('parent_compte_id', parentId),
        supabase
          .from('paiements')
          .select('*')
          .eq('parent_compte_id', parentId)
          .order('created_at', { ascending: false }),
        supabase
          .from('demandes_admission')
          .select('*')
          .eq('parent_compte_id', parentId)
          .order('date_demande', { ascending: false }),
      ]);

      return {
        ok: true,
        scope: 'PARENT',
        tarifs: tarifsData || [],
        eleves: elevesRes.data || [],
        paiements: paiementsRes.data || [],
        demandes: demandesRes.data || [],
        auditLogs: [],
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Erreur de synchronisation Supabase.',
      };
    }
  }

  static async fetchTarifsFromSupabaseWithStatus(anneeScolaire: string = '2027-2028'): Promise<FetchResult> {
    const res = await this.fetchAllFromCloud(anneeScolaire);
    if (!res.ok) return { data: null, error: res.error };
    return { data: res.tarifs || [] };
  }

  static async fetchTarifsFromSupabase(anneeScolaire: string = '2027-2028') {
    const res = await this.fetchTarifsFromSupabaseWithStatus(anneeScolaire);
    return res.data;
  }

  static async syncTarifToSupabase(tarif: {
    annee_scolaire: string;
    niveau: string;
    montant_scolarite: number;
    frais_inscription: number;
    frais_annexes: number;
  }): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const { error } = await supabase.from('tarifs_scolarite').upsert(
      {
        annee_scolaire: tarif.annee_scolaire,
        niveau: tarif.niveau,
        montant_scolarite: Math.max(0, Math.round(tarif.montant_scolarite)),
        frais_inscription: Math.max(0, Math.round(tarif.frais_inscription)),
        frais_annexes: Math.max(0, Math.round(tarif.frais_annexes)),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'annee_scolaire,niveau' }
    );
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async syncPaiementToSupabase(payment: Record<string, unknown>): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const mode = String(payment.mode_paiement || '');
    const statut = String(payment.statut_paiement || payment.statut || 'SUCCES');

    // Encaissement au guichet par un administrateur authentifié -> RPC atomique
    if (
      activeAuthScope === 'staff' &&
      (mode === 'ESPECES_GUICHET' || payment.encaisse_par === 'SECRETAIRE_GUICHET') &&
      statut === 'SUCCES'
    ) {
      const { data, error } = await supabase.rpc('enregistrer_paiement_guichet', {
        p_eleve_id: String(payment.eleve_id),
        p_montant_scolarite: Math.round(Number(payment.montant_scolarite ?? payment.montant_total ?? payment.montant) || 0),
        p_montant_don: Math.round(Number(payment.montant_don) || 0),
        p_reference: payment.reference_quittance ? String(payment.reference_quittance) : null,
        p_mode: mode || 'ESPECES_GUICHET',
        p_nom_payeur: payment.nom_payeur ? String(payment.nom_payeur) : null,
        p_telephone_payeur: payment.telephone_payeur ? String(payment.telephone_payeur) : null,
        p_nom_agent: payment.nom_agent ? String(payment.nom_agent) : currentStaffSession?.author || 'Secrétariat',
        p_observations: payment.observations ? String(payment.observations) : null,
      });

      if (error) return { ok: false, error: error.message };
      const res = data as { ok?: boolean; error?: string };
      return res?.ok ? { ok: true } : { ok: false, error: res?.error || 'Erreur encaissement guichet.' };
    }

    // Autres opérations staff (mise à jour statut / vérification manuelle)
    if (activeAuthScope !== 'staff') {
      return {
        ok: false,
        error: 'Les paiements en ligne sont validés exclusivement par le webhook serveur FedaPay.',
      };
    }

    const cleaned = cleanRecord({
      ...payment,
      montant: Math.max(0, Math.round(Number(payment.montant ?? payment.montant_total) || 0)),
      reference_fedapay: String(payment.reference_fedapay || payment.reference_quittance || payment.id),
      statut: statut === 'SUCCES' || statut === 'approved' ? 'approved' : 'pending',
    });
    delete cleaned.montant_total;
    const isUuid = (val: unknown): boolean =>
      typeof val === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

    delete cleaned.date_paiement;
    if (!isUuid(cleaned.id)) delete cleaned.id;
    if (cleaned.parent_compte_id && !isUuid(cleaned.parent_compte_id)) delete cleaned.parent_compte_id;

    const { error } = await supabase
      .from('paiements')
      .upsert(cleaned, { onConflict: 'reference_fedapay' });

    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async syncEleveToSupabase(eleve: Record<string, unknown>): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const isUuid = (val: unknown): boolean =>
      typeof val === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

    const nomComplet =
      String(eleve.nom_complet || '').trim() ||
      `${String(eleve.nom || '')} ${String(eleve.prenom || '')}`.trim() ||
      String(eleve.matricule || 'Élève');

    const cleaned = cleanRecord({
      ...eleve,
      nom_complet: nomComplet,
      scolarite_totale: Math.max(0, Math.round(Number(eleve.scolarite_totale) || 0)),
      montant_deja_paye: Math.max(0, Math.round(Number(eleve.montant_deja_paye ?? eleve.montant_paye) || 0)),
      date_modification: new Date().toISOString(),
    });
    delete cleaned.montant_paye;
    if (!isUuid(cleaned.id)) delete cleaned.id;
    if (cleaned.parent_compte_id && !isUuid(cleaned.parent_compte_id)) delete cleaned.parent_compte_id;

    const { error } = await supabase.from('eleves').upsert(cleaned, { onConflict: 'matricule' });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async syncElevesBatchToSupabase(eleves: Array<Record<string, unknown>>): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const isUuid = (val: unknown): boolean =>
      typeof val === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

    const cleaned = eleves.map((eleve) => {
      const nomComplet =
        String(eleve.nom_complet || '').trim() ||
        `${String(eleve.nom || '')} ${String(eleve.prenom || '')}`.trim() ||
        String(eleve.matricule || 'Élève');
      const row = cleanRecord({
        ...eleve,
        nom_complet: nomComplet,
        scolarite_totale: Math.max(0, Math.round(Number(eleve.scolarite_totale) || 0)),
        montant_deja_paye: Math.max(0, Math.round(Number(eleve.montant_deja_paye ?? eleve.montant_paye) || 0)),
        date_modification: new Date().toISOString(),
      });
      delete row.montant_paye;
      if (!isUuid(row.id)) delete row.id;
      if (row.parent_compte_id && !isUuid(row.parent_compte_id)) delete row.parent_compte_id;
      return row;
    });

    const { error } = await supabase.from('eleves').upsert(cleaned, { onConflict: 'matricule' });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async syncDemandeAdmissionToSupabase(demande: Record<string, unknown>): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const cleaned = cleanRecord({
      ...demande,
      parent_compte_id:
        demande.parent_compte_id ||
        (activeAuthScope === 'parent' ? currentParentAccount?.id || null : null),
    });
    const { error } = await supabase.from('demandes_admission').upsert(cleaned, { onConflict: 'id' });
    if (error && /type_demande|classe_anterieure|eleve_id/i.test(error.message)) {
      const fallback = { ...cleaned };
      if (/type_demande/i.test(error.message)) delete fallback.type_demande;
      if (/classe_anterieure/i.test(error.message)) delete fallback.classe_anterieure;
      if (/eleve_id/i.test(error.message)) delete fallback.eleve_id;
      const retry = await supabase.from('demandes_admission').upsert(fallback, { onConflict: 'id' });
      return retry.error ? { ok: false, error: retry.error.message } : { ok: true };
    }
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async sendParentMessage(payload: {
    parentId: string;
    demandeId?: string;
    paiementId?: string;
    categorie:
      | 'ADMISSION_ACCEPTEE'
      | 'ADMISSION_REFUSEE'
      | 'PAIEMENT_VALIDE'
      | 'PAIEMENT_REJETE'
      | 'INFO'
      | 'REPONSE_PARENT';
    sujet: string;
    contenu: string;
    motif?: string;
    expediteur?: 'SECRETARIAT' | 'PARENT';
  }): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const isUuid = (val: unknown): boolean =>
      typeof val === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

    if (!isUuid(payload.parentId)) {
      return { ok: false, error: 'Identifiant parent invalide pour la notification.' };
    }

    const row: Record<string, unknown> = {
      parent_id: payload.parentId,
      categorie: payload.categorie,
      expediteur: payload.expediteur || 'SECRETARIAT',
      sujet: payload.sujet.slice(0, 250),
      contenu: payload.contenu,
      est_lu: false,
    };
    if (payload.demandeId) row.demande_id = payload.demandeId;
    if (payload.paiementId && isUuid(payload.paiementId)) row.paiement_id = payload.paiementId;
    if (payload.motif) row.motif = payload.motif;

    const { error } = await supabase.from('messages').insert(row);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async fetchParentMessages(parentId: string): Promise<{
    ok: boolean;
    messages: Array<{
      id: string;
      parent_id: string;
      demande_id?: string | null;
      paiement_id?: string | null;
      categorie: string;
      expediteur: string;
      sujet: string;
      contenu: string;
      motif?: string | null;
      est_lu: boolean;
      created_at: string;
    }>;
    error?: string;
  }> {
    if (!supabase) return { ok: false, messages: [], error: ensureConfiguredMessage() };
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('id, parent_id, demande_id, paiement_id, categorie, expediteur, sujet, contenu, motif, est_lu, created_at')
        .eq('parent_id', parentId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) return { ok: false, messages: [], error: error.message };
      return { ok: true, messages: data || [] };
    } catch (err) {
      return {
        ok: false,
        messages: [],
        error: err instanceof Error ? err.message : 'Erreur chargement des messages.',
      };
    }
  }

  static async markDbMessageRead(messageId: string): Promise<SyncResult> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const { error } = await supabase
      .from('messages')
      .update({ est_lu: true, date_lecture: new Date().toISOString() })
      .eq('id', messageId);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async syncInscriptionAnnuelleToSupabase(_inscription: {
    eleve_id: string;
    eleve_matricule: string;
    annee_scolaire: string;
    classe: string;
    scolarite_totale: number;
    montant_paye: number;
    statut_reinscription: string;
  }): Promise<SyncResult> {
    return { ok: true };
  }

  static async fetchDemandesAdmissionWithStatus(): Promise<FetchResult> {
    const res = await this.fetchAllFromCloud();
    if (!res.ok) return { data: null, error: res.error };
    return { data: res.demandes || [] };
  }

  static async fetchDemandesAdmissionFromSupabase(): Promise<any[] | null> {
    const res = await this.fetchDemandesAdmissionWithStatus();
    return res.data;
  }

  static async fetchElevesWithStatus(): Promise<FetchResult> {
    const res = await this.fetchAllFromCloud();
    if (!res.ok) return { data: null, error: res.error };
    return { data: res.eleves || [] };
  }

  static async fetchElevesFromSupabase(): Promise<any[] | null> {
    const res = await this.fetchElevesWithStatus();
    return res.data;
  }

  static async fetchPaiementsWithStatus(): Promise<FetchResult> {
    const res = await this.fetchAllFromCloud();
    if (!res.ok) return { data: null, error: res.error };
    return { data: res.paiements || [] };
  }

  static async fetchPaiementsFromSupabase(): Promise<any[] | null> {
    const res = await this.fetchPaiementsWithStatus();
    return res.data;
  }

  static async fetchAuditLogsFromSupabase(): Promise<any[] | null> {
    const res = await this.fetchAllFromCloud();
    return res.ok ? res.auditLogs || [] : null;
  }

  static async syncAuditLogToSupabase(log: {
    id: string;
    date_action: string;
    type_action: string;
    auteur: string;
    description: string;
    details?: Record<string, unknown>;
    niveau_gravite: string;
  }): Promise<SyncResult> {
    if (!supabase || activeAuthScope !== 'staff' || !currentStaffSession) {
      return { ok: true };
    }
    const { error } = await supabase.from('journal_activites').upsert(log, { onConflict: 'id' });
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async deleteEleveFromSupabase(studentId: string, matricule?: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      const q = supabase.from('eleves').delete();
      const { error } = studentId
        ? await q.eq('id', studentId)
        : matricule
        ? await q.eq('matricule', matricule)
        : { error: { message: 'Identifiant manquant' } };
      return !error;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // STOCKAGE SUPABASE STORAGE (DOCUMENTS : BULLETINS & EXTRAITS)
  // ---------------------------------------------------------------------------
  static async uploadDocument(payload: {
    fileName: string;
    mimeType: string;
    base64Data: string;
    docType: 'bulletin' | 'extrait';
    demandeId?: string;
  }): Promise<{
    ok: boolean;
    id?: string;
    url?: string;
    fileName?: string;
    mimeType?: string;
    error?: string;
  }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };

    try {
      const { data: userRes } = await supabase.auth.getUser();
      const ownerId = userRes.user?.id;
      if (!ownerId) {
        return { ok: false, error: 'Connexion requise pour téléverser une pièce justificative.' };
      }

      const rawBase64 = payload.base64Data.includes(',')
        ? payload.base64Data.split(',')[1]
        : payload.base64Data;
      const binaryStr = atob(rawBase64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }

      const safeFileName = payload.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
      const storagePath = `${ownerId}/${payload.docType}-${Date.now()}-${safeFileName}`;

      const { error } = await supabase.storage
        .from('documents')
        .upload(storagePath, bytes, {
          contentType: payload.mimeType || 'application/octet-stream',
          upsert: false,
        });

      if (error) {
        return { ok: false, error: error.message };
      }

      return {
        ok: true,
        id: storagePath,
        url: `supabase-storage://documents/${storagePath}`,
        fileName: payload.fileName,
        mimeType: payload.mimeType,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Téléversement impossible.' };
    }
  }

  static async fetchAuthenticatedDocumentBlob(url: string): Promise<{
    ok: boolean;
    blobUrl?: string;
    mimeType?: string;
    error?: string;
  }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    if (!url.startsWith('supabase-storage://documents/')) {
      return { ok: false, error: 'URL de document invalide.' };
    }
    const storagePath = url.replace('supabase-storage://documents/', '');
    if (storagePath.includes('..')) {
      return { ok: false, error: 'Chemin de document invalide.' };
    }

    try {
      const { data, error } = await supabase.storage.from('documents').download(storagePath);
      if (error || !data) {
        return { ok: false, error: error?.message || 'Document introuvable.' };
      }
      const blobUrl = URL.createObjectURL(data);
      return {
        ok: true,
        blobUrl,
        mimeType: data.type || 'application/octet-stream',
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur chargement document.' };
    }
  }

  // ---------------------------------------------------------------------------
  // GESTION DES PARENTS & RÉCUPÉRATION MOT DE PASSE
  // ---------------------------------------------------------------------------
  static async listParentAccountsForStaff(): Promise<{
    ok: boolean;
    parents?: ParentAccountSummary[];
    error?: string;
  }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    try {
      const { data, error } = await supabase
        .from('parent_profiles')
        .select('id, nom_complet, telephone, email, est_actif, date_creation')
        .order('date_creation', { ascending: false });

      if (error) return { ok: false, error: error.message };
      const parents: ParentAccountSummary[] = (data || []).map((r: any) => ({
        id: String(r.id),
        nomComplet: String(r.nom_complet || ''),
        telephone: String(r.telephone || ''),
        email: r.email || undefined,
        estActif: Boolean(r.est_actif),
        dateCreation: String(r.date_creation || new Date().toISOString()),
      }));
      return { ok: true, parents };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur chargement parents.' };
    }
  }

  static async generateParentResetCodeForStaff(_payload: {
    telephone?: string;
    parentId?: string;
  }): Promise<{
    ok: boolean;
    code?: string;
    parentName?: string;
    telephone?: string;
    expiresInMinutes?: number;
    error?: string;
  }> {
    return {
      ok: false,
      error:
        'Utilisez la réinitialisation de mot de passe native dans Supabase Dashboard > Authentication > Users.',
    };
  }

  static async requestParentPasswordReset(telephoneOrEmail: string): Promise<{
    ok: boolean;
    deliveryMethod?: string;
    message?: string;
    error?: string;
  }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const trimmed = telephoneOrEmail.trim();
    if (trimmed.includes('@')) {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmed);
      if (error) return { ok: false, error: error.message };
      return {
        ok: true,
        deliveryMethod: 'email',
        message: 'Un lien de réinitialisation a été envoyé à votre adresse email.',
      };
    }
    return {
      ok: true,
      deliveryMethod: 'secretariat',
      message:
        'Pour un compte créé par téléphone sans email, veuillez contacter le Secrétariat de l’école pour réinitialiser votre accès.',
    };
  }

  static async confirmParentPasswordReset(_payload: {
    telephone: string;
    code: string;
    newPassword: string;
  }): Promise<{ ok: boolean; parent?: ParentAccount; error?: string }> {
    return {
      ok: false,
      error: 'Utilisez le lien reçu par email ou contactez le Secrétariat.',
    };
  }

  // ---------------------------------------------------------------------------
  // RÉINITIALISATION DONNÉES DÉMO (DIRECTEUR)
  // ---------------------------------------------------------------------------
  static async resetDemoData(_includeParents: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    try {
      await supabase.from('paiements').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      await supabase.from('demandes_admission').delete().neq('id', '__never__');
      await supabase.from('eleves').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Réinitialisation impossible.' };
    }
  }

  // ---------------------------------------------------------------------------
  // ASSISTANT IA PARENTS & PRÉ-INSTRUCTIONS SECRÉTARIAT (SUPABASE)
  // ---------------------------------------------------------------------------
  static async askAiAssistant(
    question: string,
    history: Array<{ role: 'user' | 'model'; text: string }>
  ): Promise<{ ok: boolean; answer?: string; activeInstructionsCount?: number; error?: string }> {
    try {
      const response = await fetch('/api/ai-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ask', question, history }),
      });
      if (!response.ok) {
        return {
          ok: false,
          error: "L'assistant automatisé est momentanément indisponible. Consultez nos tarifs ou contactez le Secrétariat.",
        };
      }
      const data = await response.json();
      if (data?.ok && data.answer) {
        return {
          ok: true,
          answer: data.answer,
          activeInstructionsCount: data.activeInstructionsCount,
        };
      }
      return { ok: false, error: data?.error || "L'assistant n'a pas pu répondre." };
    } catch {
      return {
        ok: false,
        error: "L'assistant automatisé est momentanément indisponible. Contactez directement le Secrétariat.",
      };
    }
  }

  static async listActiveAiAnnouncements(): Promise<{
    ok: boolean;
    instructions?: AiInstruction[];
    error?: string;
  }> {
    if (!supabase) return { ok: true, instructions: [] };
    try {
      const { data, error } = await supabase
        .from('ai_instructions')
        .select('*')
        .eq('est_actif', true)
        .order('date_modification', { ascending: false });
      if (error) return { ok: false, error: error.message };
      return { ok: true, instructions: (data || []).map(mapAiInstructionRow) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur chargement annonces.' };
    }
  }

  static async listAiInstructionsForStaff(): Promise<{
    ok: boolean;
    instructions?: AiInstruction[];
    error?: string;
  }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    try {
      const { data, error } = await supabase
        .from('ai_instructions')
        .select('*')
        .order('date_modification', { ascending: false });
      if (error) return { ok: false, error: error.message };
      return { ok: true, instructions: (data || []).map(mapAiInstructionRow) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur chargement instructions.' };
    }
  }

  static async saveAiInstruction(payload: {
    id?: string;
    categorie: AiInstructionCategory;
    titre: string;
    contenu: string;
    estActif?: boolean;
  }): Promise<{ ok: boolean; instruction?: AiInstruction; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const record: Record<string, unknown> = {
      categorie: payload.categorie,
      titre: payload.titre.trim(),
      contenu: payload.contenu.trim(),
      auteur: currentStaffSession?.author || 'Secrétariat',
      est_actif: payload.estActif ?? true,
      date_modification: new Date().toISOString(),
    };
    if (payload.id) record.id = payload.id;

    const { data, error } = await supabase
      .from('ai_instructions')
      .upsert(record)
      .select('*')
      .single();

    if (error || !data) return { ok: false, error: error?.message || 'Enregistrement impossible.' };
    return { ok: true, instruction: mapAiInstructionRow(data) };
  }

  static async toggleAiInstruction(id: string, estActif: boolean): Promise<{ ok: boolean; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const { error } = await supabase
      .from('ai_instructions')
      .update({ est_actif: estActif, date_modification: new Date().toISOString() })
      .eq('id', id);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  static async deleteAiInstruction(id: string): Promise<{ ok: boolean; error?: string }> {
    if (!supabase) return { ok: false, error: ensureConfiguredMessage() };
    const { error } = await supabase.from('ai_instructions').delete().eq('id', id);
    return error ? { ok: false, error: error.message } : { ok: true };
  }
}

export const VercelDbService = SupabaseSyncService;
