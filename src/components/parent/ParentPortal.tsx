import React, { useState, useEffect } from 'react';
import { 
  Search, 
  Smartphone, 
  CreditCard, 
  CheckCircle, 
  Clock, 
  Receipt, 
  User, 
  ArrowRight, 
  AlertCircle,
  Sparkles,
  HeartHandshake,
  GraduationCap,
  RotateCw,
  Mail,
  Bell,
  Link2,
  LogOut,
  ShieldCheck,
  QrCode,
  FileCheck
} from 'lucide-react';
import { Payment, PaymentMethod, Student, TuitionTariff, AdmissionRequest, ParentTab, ParentAccount } from '../../types';
import { SchoolStore, DEFAULT_SCHOOL_INFO, CURRENT_SCHOOL_YEAR } from '../../services/store';
import { SyncService } from '../../services/sync';
import { PaymentService } from '../../services/paymentService';
import { AdmissionForm } from './AdmissionForm';
import { PaymentOtpModal } from './PaymentOtpModal';
import { ReenrollmentModal } from './ReenrollmentModal';
import { ParentMessagesTab, buildParentMessages } from './ParentMessagesTab';
import { ParentAuthCard, LinkChildModal } from './ParentAuthCard';
import { ParentHistoryTab } from './ParentHistoryTab';
import { ParentAiAssistant } from './ParentAiAssistant';
import { SupabaseFedapayPortal } from './SupabaseFedapayPortal';
import { ReturningStudentForm } from './ReturningStudentForm';
import { normalizeClassLabel } from '../../lib/supabase';

interface ParentPortalProps {
  parentAccount: ParentAccount | null;
  onParentAuthenticated: (parent: ParentAccount) => void;
  onParentLogout: () => void;
  onOpenVerifyReceipt: () => void;
  students: Student[];
  admissions: AdmissionRequest[];
  payments: Payment[];
  readMessageIds: string[];
  onPaymentSuccess: (payment: Payment) => void;
  onOpenReceipt: (payment: Payment) => void;
  activeTab: ParentTab;
  setActiveTab: (tab: ParentTab) => void;
}

export const ParentPortal: React.FC<ParentPortalProps> = ({
  parentAccount,
  onParentAuthenticated,
  onParentLogout,
  onOpenVerifyReceipt,
  students,
  admissions,
  payments,
  readMessageIds,
  onPaymentSuccess,
  onOpenReceipt,
  activeTab,
  setActiveTab,
}) => {
  const school = DEFAULT_SCHOOL_INFO;

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(
    students.length > 0 ? students[0] : null
  );

  // Dynamic tariffs state
  const [tarifs, setTarifs] = useState<TuitionTariff[]>(() => SchoolStore.getTarifs(CURRENT_SCHOOL_YEAR));

  // Payment form state
  const [montant, setMontant] = useState<number>(50000);
  const [customMontant, setCustomMontant] = useState<string>('50000');
  const [montantDon, setMontantDon] = useState<number>(0);
  const [operateur, setOperateur] = useState<PaymentMethod>('ORANGE_MONEY');
  const [telephonePayeur, setTelephonePayeur] = useState(parentAccount?.telephone || '');
  const [nomPayeur, setNomPayeur] = useState(parentAccount?.nomComplet || '');

  // Modals state
  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [isReenrollModalOpen, setIsReenrollModalOpen] = useState(false);
  const [isLinkChildModalOpen, setIsLinkChildModalOpen] = useState(false);
  const [lastCompletedPayment, setLastCompletedPayment] = useState<Payment | null>(null);
  const [pendingVerificationPayment, setPendingVerificationPayment] = useState<Payment | null>(null);
  const [rejectionMessage, setRejectionMessage] = useState<string | null>(null);
  const [paymentFormError, setPaymentFormError] = useState<string>('');
  const [paiementMode, setPaiementMode] = useState<'payer' | 'ancien_eleve'>('payer');
  const [preselectedPayQuery, setPreselectedPayQuery] = useState<string | null>(null);

  // Restaure un paiement Mobile Money en attente après rechargement mobile et débloque dès validation secrétaire
  useEffect(() => {
    if (!pendingVerificationPayment) {
      if (selectedStudent) {
        const existingPending = payments.find(
          (p) => p.studentId === selectedStudent.id && p.statut === 'EN_ATTENTE_VERIFICATION'
        );
        if (existingPending && existingPending.id !== lastCompletedPayment?.id) {
          setPendingVerificationPayment(existingPending);
        }
      }
      return;
    }

    const checkMatch = (allPayments: Payment[]) => {
      const match = allPayments.find((p) => p.id === pendingVerificationPayment.id);
      if (match) {
        if (match.statut === 'SUCCES') {
          setPendingVerificationPayment(null);
          setRejectionMessage(null);
          setLastCompletedPayment(match);
          onPaymentSuccess(match);
        } else if (match.statut === 'ECHOUE') {
          setPendingVerificationPayment(null);
          setRejectionMessage(match.motifRejetPaiement || "Fonds non reçus sur le terminal de l'école");
        }
      }
    };

    checkMatch(payments);
    const unsubscribe = SchoolStore.subscribe(() => {
      checkMatch(SchoolStore.getPayments());
    });
    return () => unsubscribe();
  }, [pendingVerificationPayment, payments, selectedStudent, lastCompletedPayment, onPaymentSuccess]);

  // Sync selectedStudent when students prop updates
  useEffect(() => {
    if (selectedStudent) {
      const found = students.find((s) => s.id === selectedStudent.id);
      if (found) {
        setSelectedStudent(found);
      } else {
        setSelectedStudent(students.length > 0 ? students[0] : null);
      }
    } else if (students.length > 0) {
      setSelectedStudent(students[0]);
      setNomPayeur(students[0].nomParent || parentAccount?.nomComplet || '');
      setTelephonePayeur(students[0].telephoneParent || parentAccount?.telephone || '');
    }
  }, [students]);

  useEffect(() => {
    if (!parentAccount) {
      setSelectedStudent(null);
      setLastCompletedPayment(null);
      setPendingVerificationPayment(null);
      setRejectionMessage(null);
      setNomPayeur('');
      setTelephonePayeur('');
    } else {
      setNomPayeur((prev) => prev || parentAccount.nomComplet);
      setTelephonePayeur((prev) => prev || parentAccount.telephone);
    }
  }, [parentAccount]);

  // Sync tariffs on tab switch or store change
  useEffect(() => {
    setTarifs(SchoolStore.getTarifs(CURRENT_SCHOOL_YEAR));
  }, [activeTab]);

  // Search filter (handles matricule, nom, prenom, tel)
  const searchResults = searchQuery.trim() === ''
    ? []
    : students.filter((s) => {
        const q = searchQuery.toLowerCase();
        return (
          s.nom.toLowerCase().includes(q) ||
          s.prenom.toLowerCase().includes(q) ||
          s.matricule.toLowerCase().includes(q) ||
          (s.telephoneParent && s.telephoneParent.includes(q))
        );
      });

  // Search pending admissions matching the query
  const pendingAdmissionsMatch = searchQuery.trim() === ''
    ? []
    : (admissions || []).filter((a) => {
        const q = searchQuery.toLowerCase();
        return (
          a.statut === 'en_attente' &&
          (a.nomEnfant.toLowerCase().includes(q) ||
           a.prenomEnfant.toLowerCase().includes(q) ||
           a.id.toLowerCase().includes(q) ||
           a.telephoneParent.includes(q))
        );
      });

  const handleSelectStudent = (student: Student) => {
    setSelectedStudent(student);
    setSearchQuery('');
    setNomPayeur(student.nomParent);
    setTelephonePayeur(student.telephoneParent);
    
    // Default amount to either the remaining or 50,000
    const reste = Math.max(0, student.scolariteTotale - student.montantPaye);
    const defaultVal = reste > 0 ? Math.min(reste, 50000) : 0;
    setMontant(defaultVal);
    setCustomMontant(defaultVal.toString());
  };

  const handleOpenOtpModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setPaymentFormError('');

    const finalMontant = Number(customMontant) || 0;
    const matchedTarif = tarifs.find(
      (t) => normalizeClassLabel(t.niveau) === normalizeClassLabel(selectedStudent.classe)
    );
    const tarifOfficiel = matchedTarif ? matchedTarif.totalExigible : selectedStudent.scolariteTotale;
    const resteOfficiel = Math.max(0, tarifOfficiel - selectedStudent.montantPaye);

    if (resteOfficiel > 0 && finalMontant < resteOfficiel) {
      setPaymentFormError(
        `Montant insuffisant : le tarif officiel fixé pour la classe de ${selectedStudent.classe} est de ${resteOfficiel.toLocaleString('fr-FR')} FCFA.`
      );
      return;
    }

    if (resteOfficiel > 0 && finalMontant > resteOfficiel) {
      setPaymentFormError(
        `Montant supérieur au solde dû (${resteOfficiel.toLocaleString('fr-FR')} FCFA) pour la classe de ${selectedStudent.classe}.`
      );
      return;
    }

    if (finalMontant <= 0 && montantDon <= 0) {
      setPaymentFormError('Veuillez spécifier un montant de scolarité ou un don supérieur à 0 FCFA.');
      return;
    }

    if (!telephonePayeur || telephonePayeur.trim().length < 8) {
      setPaymentFormError('Veuillez saisir un numéro de téléphone valide pour recevoir le code OTP.');
      return;
    }

    // Open interactive OTP modal
    setIsOtpModalOpen(true);
  };

  const handleOtpConfirmSuccess = async (otpCode: string) => {
    if (!selectedStudent) return;

    const finalMontant = Number(customMontant) || 0;

    const paymentResult = await PaymentService.traiterPaiementMobileMoney({
      studentId: selectedStudent.id,
      studentMatricule: selectedStudent.matricule,
      studentNom: `${selectedStudent.prenom} ${selectedStudent.nom}`,
      studentClasse: selectedStudent.classe,
      montantScolarite: finalMontant,
      montantDon,
      operateur,
      telephone: telephonePayeur,
      nomPayeur: nomPayeur || selectedStudent.nomParent,
      codeOtp: otpCode,
      notes: montantDon > 0 
        ? `Scolarité (${finalMontant} F) + Don (${montantDon} F) - ${selectedStudent.classe} [Code OTP: ${otpCode}]` 
        : `Règlement scolarité ${selectedStudent.classe} [Code OTP: ${otpCode}]`,
    });

    // Save pending payment awaiting secretary cash verification and push to Supabase
    await SchoolStore.addPaymentAsync(paymentResult);
    setPendingVerificationPayment(paymentResult);
    void SyncService.synchroniserMaintenant();

    // Refresh selected student state
    const updatedStudent = SchoolStore.getStudents().find((s) => s.id === selectedStudent.id);
    if (updatedStudent) {
      setSelectedStudent(updatedStudent);
    }
  };

  const resteAPayer = selectedStudent 
    ? Math.max(0, selectedStudent.scolariteTotale - selectedStudent.montantPaye)
    : 0;

  const isAwaitingReenrollment = selectedStudent?.statutReinscription === 'EN_ATTENTE_REINSCRIPTION';

  const scopedStudentIds = new Set(
    parentAccount ? students.filter((s) => s.parentCompteId === parentAccount.id).map((s) => s.id) : []
  );
  const scopedAdmissions = parentAccount
    ? admissions.filter((a) => a.parentCompteId === parentAccount.id)
    : [];
  const scopedPayments = parentAccount
    ? payments.filter((p) => p.parentCompteId === parentAccount.id || scopedStudentIds.has(p.studentId))
    : [];
  const parentMessages = buildParentMessages(scopedAdmissions, scopedPayments);
  const readSet = new Set(readMessageIds);
  const unreadMessages = parentMessages.filter((m) => !readSet.has(m.id));
  const latestUnreadRefusal = unreadMessages.find((m) => m.category === 'ADMISSION_REFUSEE');
  const latestUnreadMessage = latestUnreadRefusal || unreadMessages[0];

  return (
    <div className="min-h-screen pb-16">
      {/* Hero Banner */}
      <section className="bg-gradient-to-b from-emerald-900 via-emerald-800 to-slate-900 text-white pt-7 pb-12 sm:pt-10 sm:pb-16 px-4 sm:px-6 relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px] pointer-events-none"></div>
        <div className="max-w-5xl mx-auto relative z-10 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-700/50 border border-emerald-500/40 text-emerald-200 text-[11px] sm:text-xs font-semibold mb-3 sm:mb-4">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Portail Officiel des Familles · Rentrée {CURRENT_SCHOOL_YEAR}</span>
          </div>

          <h1 className="text-2xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-white mb-6 sm:mb-8 max-w-3xl mx-auto leading-tight" style={{ textWrap: 'balance' }}>
            Réglez la scolarité et réinscrivez vos enfants en ligne en toute sérénité
          </h1>

          {/* Action Shortcut for parents */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center justify-center gap-2 sm:gap-3 max-w-xl sm:max-w-none mx-auto">
            <button
              onClick={() => setActiveTab('paiement')}
              className={`w-full sm:w-auto px-3 sm:px-5 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm flex items-center justify-center text-center ${
                activeTab === 'paiement'
                  ? 'bg-white text-slate-900 shadow-lg'
                  : 'bg-emerald-700/60 hover:bg-emerald-700 text-white border border-emerald-500/30'
              }`}
            >
              Payer une Scolarité
            </button>
            <button
              onClick={() => setActiveTab('inscription')}
              className={`w-full sm:w-auto px-3 sm:px-5 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm flex items-center justify-center text-center ${
                activeTab === 'inscription'
                  ? 'bg-white text-slate-900 shadow-lg'
                  : 'bg-emerald-700/60 hover:bg-emerald-700 text-white border border-emerald-500/30'
              }`}
            >
              Demande d'Admission
            </button>
            <button
              onClick={() => setActiveTab('messages')}
              className={`w-full sm:w-auto px-3 sm:px-5 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'messages'
                  ? 'bg-white text-slate-900 shadow-lg'
                  : 'bg-emerald-700/60 hover:bg-emerald-700 text-white border border-emerald-500/30'
              }`}
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span>Messages</span>
              {parentAccount && unreadMessages.length > 0 && (
                <span className="px-1.5 py-0.5 bg-rose-600 text-white text-[10px] font-extrabold leading-none rounded-full">
                  {unreadMessages.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('historique')}
              className={`w-full sm:w-auto px-3 sm:px-5 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm inline-flex items-center justify-center gap-1.5 ${
                activeTab === 'historique'
                  ? 'bg-white text-slate-900 shadow-lg'
                  : 'bg-emerald-700/60 hover:bg-emerald-700 text-white border border-emerald-500/30'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>Mes Reçus</span>
            </button>
            <button
              onClick={() => setActiveTab('tarifs')}
              className={`w-full sm:w-auto px-3 sm:px-5 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm flex items-center justify-center text-center ${
                activeTab === 'tarifs'
                  ? 'bg-white text-slate-900 shadow-lg'
                  : 'bg-emerald-700/60 hover:bg-emerald-700 text-white border border-emerald-500/30'
              }`}
            >
              Grille Tarifaire
            </button>
            <button
              type="button"
              onClick={onOpenVerifyReceipt}
              className="w-full sm:w-auto px-3 sm:px-4 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm inline-flex items-center justify-center gap-1.5 bg-slate-900/60 hover:bg-slate-900 text-emerald-200 border border-emerald-500/30"
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span>Vérifier un Reçu</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Container */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 -mt-8 relative z-20">
        {/* Logged-in Parent Space Status Strip */}
        {parentAccount && (
          <div className="mb-5 bg-white rounded-2xl border border-emerald-200 px-4 py-3 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  Espace Privé de {parentAccount.nomComplet}
                </p>
                <p className="text-[11px] text-slate-500 font-mono">
                  {parentAccount.telephone} · {students.length} enfant{students.length > 1 ? 's' : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsLinkChildModalOpen(true)}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Rattacher un élève</span>
              </button>
              <button
                type="button"
                onClick={() => void SyncService.synchroniserMaintenant()}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer inline-flex items-center gap-1.5"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Actualiser</span>
              </button>
              <button
                type="button"
                onClick={onParentLogout}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Déconnexion</span>
              </button>
            </div>
          </div>
        )}
        {/* Live Notification Banner when Secretary sends a refusal/response message */}
        {parentAccount && activeTab !== 'messages' && latestUnreadMessage && (
          <div
            className={`mb-6 rounded-2xl border-2 p-4 sm:p-5 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
              latestUnreadMessage.category === 'ADMISSION_REFUSEE'
                ? 'bg-rose-50 border-rose-300 text-rose-950'
                : 'bg-emerald-50 border-emerald-300 text-emerald-950'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  latestUnreadMessage.category === 'ADMISSION_REFUSEE'
                    ? 'bg-rose-600 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider block">
                  Nouveau message du Secrétariat ({unreadMessages.length})
                </span>
                <h4 className="font-bold text-sm mt-0.5">{latestUnreadMessage.title}</h4>
                {latestUnreadMessage.motif && (
                  <p className="text-xs mt-1 italic">
                    Motif : « {latestUnreadMessage.motif} »
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={() => setActiveTab('messages')}
              className={`px-4 py-2.5 text-xs font-bold rounded-xl text-white transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 shadow-sm ${
                latestUnreadMessage.category === 'ADMISSION_REFUSEE'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-emerald-700 hover:bg-emerald-600'
              }`}
            >
              <Mail className="w-4 h-4" />
              <span>Ouvrir l'onglet Messages</span>
            </button>
          </div>
        )}

        {/* Auth Gate on private parent tabs (inscription & messages) */}
        {!parentAccount && (activeTab === 'inscription' || activeTab === 'messages') && (
          <ParentAuthCard onAuthenticated={onParentAuthenticated} />
        )}

        {/* TAB 1: PAIEMENT SCOLARITE (Supabase + FedaPay Checkout.js) & PARCOURS ANCIEN ÉLÈVE */}
        {activeTab === 'paiement' && (
          <div className="space-y-5">
            <div className="max-w-4xl mx-auto bg-white rounded-2xl border border-slate-200 p-1.5 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPaiementMode('payer')}
                className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-2 ${
                  paiementMode === 'payer'
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>Élève inscrit · Payer en ligne</span>
              </button>
              <button
                type="button"
                onClick={() => setPaiementMode('ancien_eleve')}
                className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-2 ${
                  paiementMode === 'ancien_eleve'
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FileCheck className="w-4 h-4 shrink-0" />
                <span>Ancien Élève · Dépôt du Bulletin</span>
              </button>
            </div>

            {paiementMode === 'payer' ? (
              <SupabaseFedapayPortal
                mode="paiement"
                parentAccount={parentAccount}
                onParentAuthenticated={onParentAuthenticated}
                initialStudentQuery={preselectedPayQuery}
                onInitialStudentConsumed={() => setPreselectedPayQuery(null)}
              />
            ) : !parentAccount ? (
              <ParentAuthCard onAuthenticated={onParentAuthenticated} />
            ) : (
              <ReturningStudentForm
                parentAccount={parentAccount}
                admissions={scopedAdmissions}
                tarifs={tarifs}
                onGoToMessages={() => setActiveTab('messages')}
                onGoToPayMatricule={(matricule) => {
                  setPreselectedPayQuery(matricule);
                  setPaiementMode('payer');
                }}
              />
            )}
          </div>
        )}


        {/* TAB 2: INSCRIPTION / DEMANDE DE PLACE */}
        {parentAccount && activeTab === 'inscription' && (
          <AdmissionForm
            parentAccount={parentAccount}
            onSuccess={() => {
              // Saved in parent account space
            }}
            onGoToMessages={() => setActiveTab('messages')}
          />
        )}

        {/* TAB MESSAGES: RÉPONSES & MOTIFS DU SECRÉTARIAT */}
        {parentAccount && activeTab === 'messages' && (
          <ParentMessagesTab
            parentAccount={parentAccount}
            admissions={admissions}
            payments={payments}
            students={students}
            readMessageIds={readMessageIds}
            onGoToAdmission={() => setActiveTab('inscription')}
            onGoToPaymentWithStudent={(student) => {
              handleSelectStudent(student);
              setPreselectedPayQuery(student.matricule);
              setPaiementMode('payer');
              setActiveTab('paiement');
            }}
            onGoToPaymentQuery={(query) => {
              setPreselectedPayQuery(query);
              setPaiementMode('payer');
              setActiveTab('paiement');
            }}
            onOpenReceipt={onOpenReceipt}
            onSessionInvalid={onParentLogout}
          />
        )}

        {/* TAB HISTORIQUE: REÇUS SUPABASE / FEDAPAY & FRATRIE */}
        {activeTab === 'historique' && (
          <div className="space-y-6">
            <SupabaseFedapayPortal mode="historique" />
            {parentAccount && (
              <ParentHistoryTab
                parentAccount={parentAccount}
                students={students}
                admissions={admissions}
                payments={payments}
                onOpenReceipt={onOpenReceipt}
                onOpenLinkChild={() => setIsLinkChildModalOpen(true)}
                onSelectStudentToPay={(student) => {
                  handleSelectStudent(student);
                  setPreselectedPayQuery(student.matricule);
                  setPaiementMode('payer');
                  setActiveTab('paiement');
                }}
                onGoToAdmission={() => setActiveTab('inscription')}
                onOpenVerifyReceipt={onOpenVerifyReceipt}
                onSessionInvalid={onParentLogout}
              />
            )}
          </div>
        )}

        {/* TAB 3: GRILLE DES TARIFS OFFICIELS DYNAMIQUES */}
        {activeTab === 'tarifs' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-8 shadow-sm max-w-4xl mx-auto space-y-6">
            <div className="border-b border-slate-100 pb-4">
              <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider block mb-1">
                Année Scolaire {CURRENT_SCHOOL_YEAR}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                Grille des Frais de Scolarité
              </h2>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-x-auto text-xs">
              <table className="w-full min-w-[540px] text-left border-collapse">
                <thead className="bg-slate-100 text-slate-700 uppercase font-semibold text-[11px]">
                  <tr>
                    <th className="py-3 px-4">Cycle & Classes</th>
                    <th className="py-3 px-4">Scolarité Nette</th>
                    <th className="py-3 px-4">Frais Inscription</th>
                    <th className="py-3 px-4">Frais Annexes (Tenue/APE)</th>
                    <th className="py-3 px-4 text-right">Total Annuel Exigible</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-sans">
                  {tarifs.map((t, idx) => (
                    <tr key={t.id} className={idx % 2 === 1 ? 'bg-slate-50/50' : ''}>
                      <td className="py-3 px-4 font-bold text-slate-900 flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                        <span>{t.niveau}</span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        {t.montantScolarite.toLocaleString('fr-FR')} FCFA
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {t.fraisInscription > 0 ? `${t.fraisInscription.toLocaleString('fr-FR')} F` : '0 F'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {t.fraisAnnexes > 0 ? `${t.fraisAnnexes.toLocaleString('fr-FR')} F` : 'Néant'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-slate-900 text-sm">
                        {t.totalExigible.toLocaleString('fr-FR')} FCFA
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-slate-50 p-4 rounded-xl text-xs space-y-1.5 text-slate-600">
              <p className="font-semibold text-slate-800">Modalités et échéancier des versements :</p>
              <p>• <strong>1ère tranche :</strong> À l'inscription / réinscription (minimum 50 000 FCFA ou totalité de l'inscription)</p>
              <p>• <strong>2ème tranche :</strong> Avant le 15 Janvier 2028</p>
              <p>• <strong>3ème tranche (Solde) :</strong> Avant le 15 Mars 2028</p>
            </div>
          </div>
        )}

        {/* TAB 4: CONTACT & SECRETARIAT */}
        {activeTab === 'contact' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm max-w-3xl mx-auto space-y-6">
            <div>
              <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider block mb-1">
                Assistance & Informations
              </span>
              <h2 className="text-2xl font-bold text-slate-900">
                Coordonnées du Secrétariat
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Une équipe dédiée est à votre disposition pour vous orienter dans vos paiements et démarches scolaires.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <h4 className="font-bold text-slate-900 text-sm">Bureau du Secrétariat</h4>
                <p className="text-slate-600">{school.adresse}</p>
                <p className="text-slate-600">{school.ville}, {school.pays}</p>
                <p className="text-slate-600 font-semibold mt-2">
                  Tél direct : {school.telephone}
                </p>
                <p className="text-slate-600 font-mono text-[11px]">
                  Email : {school.email}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <h4 className="font-bold text-slate-900 text-sm">Horaires d'Ouverture Caisse</h4>
                <p className="text-slate-600">Du Lundi au Vendredi :</p>
                <p className="font-semibold text-slate-800">07h30 - 12h30 · 15h00 - 17h30</p>
                <p className="text-slate-600 mt-2">Samedi :</p>
                <p className="font-semibold text-slate-800">08h00 - 12h00 (Sur permanence)</p>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* OTP Verification Modal */}
      {selectedStudent && (
        <PaymentOtpModal
          isOpen={isOtpModalOpen}
          onClose={() => setIsOtpModalOpen(false)}
          student={selectedStudent}
          montantScolarite={Number(customMontant) || 0}
          montantDon={montantDon}
          totalMontant={(Number(customMontant) || 0) + montantDon}
          operateur={operateur}
          telephone={telephonePayeur}
          nomPayeur={nomPayeur}
          onConfirmSuccess={handleOtpConfirmSuccess}
        />
      )}

      {/* Reenrollment Modal */}
      {selectedStudent && (
        <ReenrollmentModal
          isOpen={isReenrollModalOpen}
          onClose={() => setIsReenrollModalOpen(false)}
          student={selectedStudent}
          onReenrolled={(updated) => {
            setSelectedStudent(updated);
            const reste = Math.max(0, updated.scolariteTotale - updated.montantPaye);
            setCustomMontant(reste > 0 ? Math.min(reste, 50000).toString() : '0');
          }}
        />
      )}

      {/* Link Existing Child Modal */}
      {parentAccount && (
        <LinkChildModal
          isOpen={isLinkChildModalOpen}
          defaultPhone={parentAccount.telephone}
          onClose={() => setIsLinkChildModalOpen(false)}
          onLinked={() => {
            void SyncService.synchroniserMaintenant();
          }}
        />
      )}

      {/* Floating Parent AI Assistant (always live-synced with secretary instructions) */}
      <ParentAiAssistant />
    </div>
  );
};
