import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Mail,
  XCircle,
  CheckCircle2,
  Search,
  Clock,
  FileText,
  ArrowRight,
  CheckCheck,
  Receipt,
  AlertTriangle,
  Inbox,
  School,
  ShieldCheck,
  ShieldAlert,
  RotateCw,
} from 'lucide-react';
import { AdmissionRequest, ParentAccount, Payment, Student } from '../../types';
import { SchoolStore } from '../../services/store';
import { SyncService } from '../../services/sync';
import { SupabaseSyncService } from '../../services/supabaseClient';

function getScopedReadStorageKey(): string {
  return `edupay_parent_read_messages_v5__${SchoolStore.getScope()}`;
}

export type ParentMessageCategory =
  | 'ADMISSION_REFUSEE'
  | 'ADMISSION_ACCEPTEE'
  | 'PAIEMENT_REFUSE'
  | 'PAIEMENT_VALIDE';

export interface ParentNotificationMessage {
  id: string;
  category: ParentMessageCategory;
  date: string;
  title: string;
  childName: string;
  parentName: string;
  parentPhone: string;
  classe: string;
  referenceId: string;
  body: string;
  motif?: string;
  documentName?: string;
  matriculeAttribue?: string;
  admission?: AdmissionRequest;
  payment?: Payment;
  dbMessageId?: string;
  isDbRead?: boolean;
}

export function getReadMessageIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getScopedReadStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // ignore storage parse error
  }
  return [];
}

function saveReadMessageIds(ids: string[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getScopedReadStorageKey(), JSON.stringify(ids));
  } catch {
    // ignore storage quota error on mobile private browsing
  }
  window.dispatchEvent(new Event('edupay_messages_read_change'));
}

export function markMessageAsRead(msgId: string) {
  const existing = getReadMessageIds();
  if (!existing.includes(msgId)) {
    saveReadMessageIds([...existing, msgId]);
  }
}

export function markAllMessagesAsRead(msgIds: string[]) {
  const existing = new Set(getReadMessageIds());
  msgIds.forEach((id) => existing.add(id));
  saveReadMessageIds(Array.from(existing));
}

export function buildParentMessages(
  admissions: AdmissionRequest[],
  payments: Payment[]
): ParentNotificationMessage[] {
  const list: ParentNotificationMessage[] = [];

  for (const adm of admissions) {
    if (adm.statut === 'refuse') {
      list.push({
        id: `MSG_ADM_${adm.id}_refuse`,
        category: 'ADMISSION_REFUSEE',
        date: adm.dateTraitement || adm.dateDemande,
        title: `Demande d'admission non retenue — ${adm.prenomEnfant} ${adm.nomEnfant}`,
        childName: `${adm.prenomEnfant} ${adm.nomEnfant}`,
        parentName: adm.nomParent,
        parentPhone: adm.telephoneParent,
        classe: adm.classeDemandee,
        referenceId: adm.id,
        documentName: adm.bulletinNomFichier || 'Bulletin fourni',
        motif: adm.motifRefus || 'Bulletin non conforme ou places indisponibles dans cette classe.',
        body: `Bonjour ${adm.nomParent}, après vérification du dossier et du bulletin de ${adm.prenomEnfant} ${adm.nomEnfant} pour la classe de ${adm.classeDemandee}, le secrétariat ne peut malheureusement pas valider cette demande pour le motif indiqué ci-dessous.`,
        admission: adm,
      });
    } else if (adm.statut === 'accepte') {
      list.push({
        id: `MSG_ADM_${adm.id}_accepte`,
        category: 'ADMISSION_ACCEPTEE',
        date: adm.dateTraitement || adm.dateDemande,
        title: `Admission validée — ${adm.prenomEnfant} ${adm.nomEnfant}`,
        childName: `${adm.prenomEnfant} ${adm.nomEnfant}`,
        parentName: adm.nomParent,
        parentPhone: adm.telephoneParent,
        classe: adm.classeDemandee,
        referenceId: adm.id,
        documentName: adm.bulletinNomFichier || 'Bulletin officiel',
        matriculeAttribue: adm.matriculeAttribue,
        body: `Félicitations ${adm.nomParent} ! Le bulletin et le dossier de ${adm.prenomEnfant} ${adm.nomEnfant} (${adm.classeDemandee}) ont été approuvés par le secrétariat. Le matricule ${adm.matriculeAttribue || ''} a été attribué : vous pouvez dès maintenant régler la scolarité.`,
        admission: adm,
      });
    }
  }

  for (const pay of payments) {
    if (pay.statut === 'ECHOUE') {
      list.push({
        id: `MSG_PAY_${pay.id}_echoue`,
        category: 'PAIEMENT_REFUSE',
        date: pay.date,
        title: `Paiement Mobile Money non validé (${pay.montant.toLocaleString('fr-FR')} FCFA) — ${pay.studentNom}`,
        childName: pay.studentNom,
        parentName: pay.nomPayeur,
        parentPhone: pay.telephonePayeur || '',
        classe: pay.studentClasse,
        referenceId: pay.reference,
        motif: pay.motifRejetPaiement || 'Fonds non reçus sur le compte Mobile Money de l\'établissement.',
        body: `Votre déclaration de paiement de ${pay.montant.toLocaleString('fr-FR')} FCFA${pay.codeOtp ? ` (Code OTP : ${pay.codeOtp})` : ''} n'a pas pu être confirmée par la caisse.`,
        payment: pay,
      });
    } else if (pay.statut === 'SUCCES' && pay.mode !== 'ESPECES_GUICHET') {
      list.push({
        id: `MSG_PAY_${pay.id}_succes`,
        category: 'PAIEMENT_VALIDE',
        date: pay.dateValidationSecretaire || pay.date,
        title: `Paiement confirmé & Reçu disponible (${pay.montant.toLocaleString('fr-FR')} FCFA) — ${pay.studentNom}`,
        childName: pay.studentNom,
        parentName: pay.nomPayeur,
        parentPhone: pay.telephonePayeur || '',
        classe: pay.studentClasse,
        referenceId: pay.reference,
        body: `Le secrétariat a bien vérifié la réception de votre versement de ${pay.montant.toLocaleString('fr-FR')} FCFA pour ${pay.studentNom}. Votre quittance officielle certifiée est disponible.`,
        payment: pay,
      });
    }
  }

  return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

export function getUnreadParentMessagesCount(
  admissions: AdmissionRequest[],
  payments: Payment[]
): number {
  const messages = buildParentMessages(admissions, payments);
  const readIds = new Set(getReadMessageIds());
  return messages.filter((m) => !readIds.has(m.id)).length;
}

interface ParentMessagesTabProps {
  parentAccount: ParentAccount | null;
  admissions: AdmissionRequest[];
  payments: Payment[];
  students: Student[];
  readMessageIds: string[];
  onGoToAdmission: () => void;
  onGoToPaymentWithStudent: (student: Student) => void;
  onGoToPaymentQuery?: (query: string) => void;
  onOpenReceipt: (payment: Payment) => void;
  onSessionInvalid?: () => void;
}

interface DbMessageRow {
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
}

function mapDbCategory(cat: string): ParentMessageCategory {
  if (cat === 'ADMISSION_REFUSEE') return 'ADMISSION_REFUSEE';
  if (cat === 'PAIEMENT_REJETE' || cat === 'PAIEMENT_REFUSE') return 'PAIEMENT_REFUSE';
  if (cat === 'PAIEMENT_VALIDE') return 'PAIEMENT_VALIDE';
  return 'ADMISSION_ACCEPTEE';
}

function extractMatriculeFromText(text: string): string | undefined {
  const m = text.match(/EDU-\d{2}-\d{3,6}/i);
  return m ? m[0].toUpperCase() : undefined;
}

export const ParentMessagesTab: React.FC<ParentMessagesTabProps> = ({
  parentAccount,
  admissions,
  payments,
  students,
  readMessageIds,
  onGoToAdmission,
  onGoToPaymentWithStudent,
  onGoToPaymentQuery,
  onOpenReceipt,
  onSessionInvalid,
}) => {
  const [filter, setFilter] = useState<'ALL' | 'UNREAD' | 'REFUSED' | 'ACCEPTED' | 'PAYMENTS'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [validationState, setValidationState] = useState<'checking' | 'authorized' | 'denied'>('checking');
  const [verifiedOwnerId, setVerifiedOwnerId] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [validationRetryKey, setValidationRetryKey] = useState(0);
  const [dbMessages, setDbMessages] = useState<DbMessageRow[]>([]);
  const onSessionInvalidRef = useRef(onSessionInvalid);
  onSessionInvalidRef.current = onSessionInvalid;

  useEffect(() => {
    let cancelled = false;
    setValidationState('checking');
    setVerifiedOwnerId(null);
    setValidationError(null);

    const verifyOwnerToken = async () => {
      const res = await SupabaseSyncService.validateParentToken(parentAccount?.id);
      if (cancelled) return;

      if (res.valid && res.parent?.id) {
        setVerifiedOwnerId(res.parent.id);
        setValidationState('authorized');
        setValidationError(null);
        return;
      }

      setVerifiedOwnerId(null);
      setValidationState('denied');
      setValidationError(res.error || 'Votre session a expiré. Veuillez vous reconnecter.');
      if (res.unauthorized && onSessionInvalidRef.current) {
        onSessionInvalidRef.current();
      }
    };

    void verifyOwnerToken();
    return () => {
      cancelled = true;
    };
  }, [parentAccount?.id, validationRetryKey]);

  useEffect(() => {
    if (validationState !== 'authorized' || !verifiedOwnerId) {
      setDbMessages([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const res = await SupabaseSyncService.fetchParentMessages(verifiedOwnerId);
      if (!cancelled && res.ok) {
        setDbMessages(res.messages);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [validationState, verifiedOwnerId, admissions.length, payments.length]);

  // Filtrage strict par propriétaire validé par le serveur (aucune fuite inter-utilisateurs)
  const ownedData = useMemo(() => {
    if (validationState !== 'authorized' || !verifiedOwnerId) {
      return { students: [] as Student[], admissions: [] as AdmissionRequest[], payments: [] as Payment[] };
    }
    const ownedStudents = students.filter((s) => s.parentCompteId === verifiedOwnerId);
    const ownedStudentIds = new Set(ownedStudents.map((s) => s.id));
    const ownedAdmissions = admissions.filter((a) => a.parentCompteId === verifiedOwnerId);
    const ownedPayments = payments.filter(
      (p) => p.parentCompteId === verifiedOwnerId || ownedStudentIds.has(p.studentId)
    );
    return {
      students: ownedStudents,
      admissions: ownedAdmissions,
      payments: ownedPayments,
    };
  }, [validationState, verifiedOwnerId, students, admissions, payments]);

  const allMessages = useMemo(() => {
    const derived = buildParentMessages(ownedData.admissions, ownedData.payments);
    const admById = new Map(ownedData.admissions.map((a) => [a.id, a]));
    const payById = new Map(ownedData.payments.map((p) => [p.id, p]));

    const coveredDemandeKeys = new Set<string>();
    const coveredPaiementKeys = new Set<string>();

    const fromDb: ParentNotificationMessage[] = dbMessages.map((row) => {
      const category = mapDbCategory(row.categorie);
      const linkedAdm = row.demande_id ? admById.get(row.demande_id) : undefined;
      const linkedPay = row.paiement_id ? payById.get(row.paiement_id) : undefined;
      if (row.demande_id) coveredDemandeKeys.add(`${row.demande_id}:${category}`);
      if (row.paiement_id) coveredPaiementKeys.add(`${row.paiement_id}:${category}`);

      const matricule =
        linkedAdm?.matriculeAttribue ||
        extractMatriculeFromText(`${row.sujet} ${row.contenu}`);

      return {
        id: `DB_${row.id}`,
        dbMessageId: row.id,
        isDbRead: Boolean(row.est_lu),
        category,
        date: row.created_at,
        title: row.sujet,
        childName: linkedAdm
          ? `${linkedAdm.prenomEnfant} ${linkedAdm.nomEnfant}`
          : linkedPay?.studentNom || '',
        parentName: linkedAdm?.nomParent || parentAccount?.nomComplet || '',
        parentPhone: linkedAdm?.telephoneParent || parentAccount?.telephone || '',
        classe: linkedAdm?.classeDemandee || linkedPay?.studentClasse || '',
        referenceId: row.demande_id || linkedPay?.reference || row.id.slice(0, 8),
        body: row.contenu,
        motif: row.motif || undefined,
        documentName: linkedAdm?.bulletinNomFichier,
        matriculeAttribue: matricule,
        admission: linkedAdm,
        payment: linkedPay,
      };
    });

    const nonDuplicateDerived = derived.filter((d) => {
      if (d.admission && coveredDemandeKeys.has(`${d.admission.id}:${d.category}`)) {
        return false;
      }
      if (d.payment && coveredPaiementKeys.has(`${d.payment.id}:${d.category}`)) {
        return false;
      }
      return true;
    });

    return [...fromDb, ...nonDuplicateDerived].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [dbMessages, ownedData, parentAccount]);

  const readSet = useMemo(() => {
    const s = new Set(readMessageIds);
    for (const m of allMessages) {
      if (m.isDbRead) s.add(m.id);
    }
    return s;
  }, [readMessageIds, allMessages]);

  const markOneRead = (msg: ParentNotificationMessage) => {
    markMessageAsRead(msg.id);
    if (msg.dbMessageId && !msg.isDbRead) {
      setDbMessages((prev) =>
        prev.map((row) => (row.id === msg.dbMessageId ? { ...row, est_lu: true } : row))
      );
      void SupabaseSyncService.markDbMessageRead(msg.dbMessageId);
    }
  };

  const markEveryRead = () => {
    markAllMessagesAsRead(allMessages.map((m) => m.id));
    const unreadDbIds = allMessages
      .filter((m) => m.dbMessageId && !m.isDbRead)
      .map((m) => m.dbMessageId as string);
    if (unreadDbIds.length > 0) {
      setDbMessages((prev) => prev.map((row) => ({ ...row, est_lu: true })));
      unreadDbIds.forEach((id) => {
        void SupabaseSyncService.markDbMessageRead(id);
      });
    }
  };

  const counts = useMemo(() => {
    return {
      all: allMessages.length,
      unread: allMessages.filter((m) => !readSet.has(m.id)).length,
      refused: allMessages.filter((m) => m.category === 'ADMISSION_REFUSEE').length,
      accepted: allMessages.filter((m) => m.category === 'ADMISSION_ACCEPTEE').length,
      payments: allMessages.filter(
        (m) => m.category === 'PAIEMENT_REFUSE' || m.category === 'PAIEMENT_VALIDE'
      ).length,
    };
  }, [allMessages, readSet]);

  const filteredMessages = useMemo(() => {
    return allMessages.filter((msg) => {
      if (filter === 'UNREAD' && readSet.has(msg.id)) return false;
      if (filter === 'REFUSED' && msg.category !== 'ADMISSION_REFUSEE') return false;
      if (filter === 'ACCEPTED' && msg.category !== 'ADMISSION_ACCEPTEE') return false;
      if (
        filter === 'PAYMENTS' &&
        msg.category !== 'PAIEMENT_REFUSE' &&
        msg.category !== 'PAIEMENT_VALIDE'
      ) {
        return false;
      }

      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        return (
          msg.childName.toLowerCase().includes(q) ||
          msg.parentName.toLowerCase().includes(q) ||
          msg.parentPhone.toLowerCase().includes(q) ||
          msg.referenceId.toLowerCase().includes(q) ||
          (msg.motif && msg.motif.toLowerCase().includes(q))
        );
      }

      return true;
    });
  }, [allMessages, filter, searchQuery, readSet]);

  const handlePayForAccepted = async (msg: ParentNotificationMessage) => {
    markOneRead(msg);
    const matricule =
      msg.matriculeAttribue || extractMatriculeFromText(`${msg.title} ${msg.body}`);

    if (onGoToPaymentQuery && (matricule || msg.childName)) {
      onGoToPaymentQuery(matricule || msg.childName);
      return;
    }

    const findMatch = (list: Student[]) =>
      list.find(
        (s) =>
          (matricule && s.matricule.toUpperCase() === matricule.toUpperCase()) ||
          (msg.childName && `${s.prenom} ${s.nom}`.toLowerCase() === msg.childName.toLowerCase())
      );
    let matchingStudent = findMatch(ownedData.students);
    if (!matchingStudent) {
      await SyncService.synchroniserMaintenant();
      matchingStudent = findMatch(
        SchoolStore.getStudents().filter((s) => s.parentCompteId === verifiedOwnerId)
      );
    }
    if (matchingStudent) {
      onGoToPaymentWithStudent(matchingStudent);
    }
  };

  if (validationState === 'checking') {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-sm space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 animate-pulse" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            Vérification de votre accès sécurisé...
          </h3>
          <p className="text-xs text-slate-500">
            Contrôle d'identité en cours auprès du serveur avant l'affichage de vos messages privés.
          </p>
        </div>
      </div>
    );
  }

  if (validationState === 'denied') {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-white rounded-2xl border border-rose-200 p-8 sm:p-10 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">
              Connexion requise
            </h3>
            <p className="text-xs text-rose-700 max-w-md mx-auto">
              {validationError || 'Votre session a expiré. Veuillez vous reconnecter à votre espace.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setValidationRetryKey((k) => k + 1)}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer inline-flex items-center gap-1.5"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Revérifier</span>
            </button>
            {onSessionInvalid && (
              <button
                type="button"
                onClick={onSessionInvalid}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                Se reconnecter à mon espace
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  Messages & Réponses du Secrétariat
                </h2>
                {counts.unread > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold">
                    {counts.unread} non lu{counts.unread > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            </div>
          </div>

          {counts.unread > 0 && (
            <button
              onClick={markEveryRead}
              className="w-full sm:w-auto px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <CheckCheck className="w-4 h-4 text-emerald-700" />
              <span>Tout marquer comme lu</span>
            </button>
          )}
        </div>

        {/* Search & Filters */}
        <div className="pt-4 space-y-3">
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrer par nom de l'élève, nom du parent, numéro de téléphone ou N° de dossier..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setFilter('ALL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                filter === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Tous ({counts.all})
            </button>
            <button
              onClick={() => setFilter('UNREAD')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                filter === 'UNREAD'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
              }`}
            >
              Non lus ({counts.unread})
            </button>
            <button
              onClick={() => setFilter('REFUSED')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                filter === 'REFUSED'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
              }`}
            >
              Dossiers refusés ({counts.refused})
            </button>
            <button
              onClick={() => setFilter('ACCEPTED')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                filter === 'ACCEPTED'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              Admissions validées ({counts.accepted})
            </button>
            <button
              onClick={() => setFilter('PAYMENTS')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                filter === 'PAYMENTS'
                  ? 'bg-indigo-700 text-white border-indigo-700'
                  : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
              }`}
            >
              Paiements ({counts.payments})
            </button>
          </div>
        </div>
      </div>

      {/* Messages List */}
      {filteredMessages.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Inbox className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            Aucune notification disponible
          </h3>
          <button
            onClick={onGoToAdmission}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white transition-colors cursor-pointer"
          >
            <span>Déposer une demande d'admission</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredMessages.map((msg) => {
            const isUnread = !readSet.has(msg.id);
            const formattedDate = new Date(msg.date).toLocaleString('fr-FR', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            const isRefusal = msg.category === 'ADMISSION_REFUSEE';
            const isAccepted = msg.category === 'ADMISSION_ACCEPTEE';
            const isPayRefused = msg.category === 'PAIEMENT_REFUSE';

            return (
              <div
                key={msg.id}
                onClick={() => {
                  if (isUnread) markOneRead(msg);
                }}
                className={`rounded-2xl border p-4 sm:p-6 transition-all shadow-sm ${
                  isRefusal
                    ? isUnread
                      ? 'bg-rose-50/90 border-rose-300 ring-2 ring-rose-200'
                      : 'bg-white border-rose-200'
                    : isAccepted
                    ? isUnread
                      ? 'bg-emerald-50/90 border-emerald-300 ring-2 ring-emerald-200'
                      : 'bg-white border-emerald-200'
                    : isPayRefused
                    ? isUnread
                      ? 'bg-amber-50/90 border-amber-300 ring-2 ring-amber-200'
                      : 'bg-white border-amber-200'
                    : isUnread
                    ? 'bg-emerald-50/60 border-emerald-300 ring-2 ring-emerald-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                {/* Top Header Row */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 mb-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isRefusal
                          ? 'bg-rose-100 text-rose-700'
                          : isAccepted
                          ? 'bg-emerald-100 text-emerald-700'
                          : isPayRefused
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {isRefusal ? (
                        <XCircle className="w-5 h-5" />
                      ) : isPayRefused ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isRefusal
                              ? 'bg-rose-600 text-white'
                              : isAccepted
                              ? 'bg-emerald-700 text-white'
                              : isPayRefused
                              ? 'bg-amber-600 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {isRefusal
                            ? 'Dossier refusé par le secrétariat'
                            : isAccepted
                            ? 'Admission validée'
                            : isPayRefused
                            ? 'Paiement non validé'
                            : 'Paiement confirmé'}
                        </span>

                        {isUnread && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
                            Nouveau
                          </span>
                        )}

                        <span className="text-[11px] font-mono text-slate-500 break-all">
                          Réf: {msg.referenceId}
                        </span>
                      </div>

                      <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-1 break-words">
                        {msg.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 mt-1">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                          <School className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          De : Secrétariat
                        </span>
                        <span className="hidden sm:inline">•</span>
                        <span className="break-words">Parent : {msg.parentName} ({msg.parentPhone || 'N/A'})</span>
                        <span className="hidden sm:inline">•</span>
                        <span>Classe : {msg.classe}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0 pl-12 sm:pl-0">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formattedDate}</span>
                  </div>
                </div>

                {/* Body Content */}
                <p className="text-xs text-slate-700 leading-relaxed mb-3">
                  {msg.body}
                </p>

                {/* Explicit Secretary Motif Box for Refusal */}
                {msg.motif && (
                  <div
                    className={`rounded-xl p-4 border mb-4 ${
                      isRefusal
                        ? 'bg-rose-50 border-rose-200 text-rose-950'
                        : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider block mb-1 opacity-80">
                      Motif communiqué par le secrétaire :
                    </span>
                    <p className="text-xs sm:text-sm font-bold leading-relaxed">
                      « {msg.motif} »
                    </p>
                    {msg.documentName && (
                      <p className="text-[11px] mt-2 flex items-center gap-1 opacity-80 font-mono break-all">
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span>Document examiné : {msg.documentName}</span>
                      </p>
                    )}
                  </div>
                )}

                {/* Action Footer */}
                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    {isUnread ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markOneRead(msg);
                        }}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                      >
                        Marquer comme lu
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                        <CheckCheck className="w-3.5 h-3.5" /> Lu
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    {isRefusal && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markOneRead(msg);
                          onGoToAdmission();
                        }}
                        className="w-full sm:w-auto justify-center px-4 py-2 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <span>Corriger et soumettre une nouvelle demande</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}

                    {isAccepted && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePayForAccepted(msg);
                        }}
                        className="w-full sm:w-auto justify-center px-4 py-2 text-xs font-bold rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <span>Payer la scolarité maintenant</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}

                    {msg.category === 'PAIEMENT_VALIDE' && msg.payment && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markOneRead(msg);
                          onOpenReceipt(msg.payment!);
                        }}
                        className="w-full sm:w-auto justify-center px-4 py-2 text-xs font-bold rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <Receipt className="w-3.5 h-3.5 shrink-0" />
                        <span>Imprimer le Reçu Officiel</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
