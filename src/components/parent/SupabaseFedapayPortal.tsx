import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Printer,
  Receipt,
  RefreshCw,
  User,
  GraduationCap,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import {
  type EleveRecord,
  type PaiementRecord,
  type TarifRecord,
  isSupabaseConfigured,
  searchEleves,
  getEleveById,
  getEleveByMatricule,
  getTarifForClasseFromSupabase,
  getPaiementsByEleve,
  getPaiementByReference,
  waitForWebhookPaymentConfirmation,
} from '../../lib/supabase';
import { isFedapayConfigured, launchFedaPayCheckout } from '../../lib/fedapay';
import { FedapayReceiptModal } from '../FedapayReceiptModal';
import { ParentAccount } from '../../types';
import { PendingReenrollmentBulletinCard } from './PendingReenrollmentBulletinCard';

interface SupabaseFedapayPortalProps {
  mode?: 'paiement' | 'historique';
  parentAccount?: ParentAccount | null;
  onParentAuthenticated?: (parent: ParentAccount) => void;
  initialStudentQuery?: string | null;
  onInitialStudentConsumed?: () => void;
}

function formatFcfa(value: number): string {
  return `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} FCFA`;
}

export const SupabaseFedapayPortal: React.FC<SupabaseFedapayPortalProps> = ({
  mode = 'paiement',
  parentAccount,
  onParentAuthenticated,
  initialStudentQuery,
  onInitialStudentConsumed,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<EleveRecord[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [selectedEleve, setSelectedEleve] = useState<EleveRecord | null>(null);
  const [officialTarif, setOfficialTarif] = useState<TarifRecord | null>(null);
  const [isLoadingTarif, setIsLoadingTarif] = useState(false);
  const [paiements, setPaiements] = useState<PaiementRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const [montantInput, setMontantInput] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [paymentSuccess, setPaymentSuccess] = useState('');
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const [pendingWebhookRef, setPendingWebhookRef] = useState<string | null>(null);

  const [activeReceipt, setActiveReceipt] = useState<{
    eleve: EleveRecord;
    paiement: PaiementRecord;
  } | null>(null);

  const loadHistory = useCallback(async (eleveId: string) => {
    setIsLoadingHistory(true);
    const res = await getPaiementsByEleve(eleveId);
    setIsLoadingHistory(false);
    if (!res.error) {
      setPaiements(res.data);
    }
  }, []);

  const loadTarifAndSetAmount = useCallback(async (eleve: EleveRecord) => {
    setIsLoadingTarif(true);
    const tarifRes = await getTarifForClasseFromSupabase(eleve.classe);
    setIsLoadingTarif(false);
    const foundTarif = tarifRes.data || null;
    setOfficialTarif(foundTarif);

    const tarifTotal = foundTarif ? foundTarif.total_exigible : eleve.scolarite_totale;
    const exigible = Math.max(0, tarifTotal - eleve.montant_deja_paye);
    setMontantInput(exigible > 0 ? String(exigible) : '');
  }, []);

  const refreshSelectedEleve = useCallback(
    async (eleveId: string) => {
      const res = await getEleveById(eleveId);
      if (res.data) {
        setSelectedEleve(res.data);
        await loadTarifAndSetAmount(res.data);
      }
      await loadHistory(eleveId);
    },
    [loadHistory, loadTarifAndSetAmount]
  );

  // Auto-sélection quand le parent clique depuis un message de validation ou un dossier Ancien Élève
  useEffect(() => {
    if (!initialStudentQuery || !isSupabaseConfigured) return;
    const q = initialStudentQuery.trim();
    if (!q) return;

    void (async () => {
      setIsSearching(true);
      setSearchError('');
      let found: EleveRecord | null = null;
      const byMat = await getEleveByMatricule(q);
      if (byMat.data) {
        found = byMat.data;
      } else {
        const res = await searchEleves(q);
        if (res.data.length === 1) {
          found = res.data[0];
        } else if (res.data.length > 1) {
          setSearchQuery(q);
          setSearchResults(res.data);
          setHasSearched(true);
        } else if (res.error) {
          setSearchError(res.error);
        }
      }
      setIsSearching(false);
      if (found) {
        setSelectedEleve(found);
        setSearchQuery('');
        setSearchResults([]);
        setHasSearched(false);
        await loadTarifAndSetAmount(found);
        void loadHistory(found.id);
      }
      onInitialStudentConsumed?.();
    })();
  }, [initialStudentQuery, loadHistory, loadTarifAndSetAmount, onInitialStudentConsumed]);

  // Live debounced search on Supabase `eleves`
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setHasSearched(false);
      setSearchError('');
      return;
    }

    const timer = setTimeout(() => {
      void (async () => {
        setIsSearching(true);
        setSearchError('');
        const res = await searchEleves(trimmed);
        setIsSearching(false);
        setHasSearched(true);
        if (res.error) {
          setSearchError(res.error);
          setSearchResults([]);
        } else {
          setSearchResults(res.data);
        }
      })();
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    setSearchError('');
    const res = await searchEleves(searchQuery.trim());
    setIsSearching(false);
    setHasSearched(true);
    if (res.error) {
      setSearchError(res.error);
      setSearchResults([]);
    } else {
      setSearchResults(res.data);
      if (res.data.length === 1) {
        handleSelectEleve(res.data[0]);
      }
    }
  };

  const handleSelectEleve = (eleve: EleveRecord) => {
    setSelectedEleve(eleve);
    setPaymentError('');
    setPaymentSuccess('');
    setSearchResults([]);
    setHasSearched(false);
    void loadTarifAndSetAmount(eleve);
    void loadHistory(eleve.id);
  };

  const tarifOfficielClasse = selectedEleve
    ? officialTarif
      ? officialTarif.total_exigible
      : selectedEleve.scolarite_totale
    : 0;
  const resteAPayer = selectedEleve
    ? Math.max(0, tarifOfficielClasse - selectedEleve.montant_deja_paye)
    : 0;
  const pctPaye =
    selectedEleve && tarifOfficielClasse > 0
      ? Math.min(100, Math.round((selectedEleve.montant_deja_paye / tarifOfficielClasse) * 100))
      : 0;

  // Validation stricte en temps réel selon la Grille des Tarifs officielle
  const montantSaisiNum = montantInput.trim() === '' ? NaN : Math.round(Number(montantInput));
  let montantValidationError = '';
  if (selectedEleve && resteAPayer > 0) {
    if (!Number.isFinite(montantSaisiNum) || montantSaisiNum <= 0) {
      montantValidationError = `Veuillez saisir le montant officiel fixé pour la classe de ${selectedEleve.classe} (${formatFcfa(resteAPayer)}).`;
    } else if (montantSaisiNum < resteAPayer) {
      montantValidationError =
        selectedEleve.montant_deja_paye > 0
          ? `Montant insuffisant : le reste à payer officiel pour la classe de ${selectedEleve.classe} est de ${formatFcfa(resteAPayer)} (tarif annuel : ${formatFcfa(tarifOfficielClasse)}).`
          : `Montant insuffisant : le tarif officiel fixé pour la classe de ${selectedEleve.classe} est de ${formatFcfa(tarifOfficielClasse)}.`;
    } else if (montantSaisiNum > resteAPayer) {
      montantValidationError = `Montant invalide : le montant saisi (${formatFcfa(montantSaisiNum)}) dépasse le montant exigible pour la classe de ${selectedEleve.classe} (${formatFcfa(resteAPayer)}).`;
    }
  }
  const isAwaitingReenrollment =
    selectedEleve?.statut_reinscription === 'EN_ATTENTE_REINSCRIPTION';

  const isPaymentBlocked =
    isAwaitingReenrollment ||
    isSavingPayment ||
    isLoadingTarif ||
    !isFedapayConfigured ||
    resteAPayer <= 0 ||
    Boolean(montantValidationError);

  const handlePayWithFedaPay = (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError('');
    setPaymentSuccess('');

    if (!selectedEleve) {
      setPaymentError('Veuillez d’abord rechercher et sélectionner un élève.');
      return;
    }

    if (selectedEleve.statut_reinscription === 'EN_ATTENTE_REINSCRIPTION') {
      setPaymentError(
        "Réinscription annuelle : veuillez téléverser la photo de votre bulletin de fin d'année pour validation par le secrétariat avant de procéder au paiement."
      );
      return;
    }

    if (montantValidationError) {
      setPaymentError(montantValidationError);
      return;
    }

    const montantSaisi = Math.round(Number(montantInput));
    if (!Number.isFinite(montantSaisi) || montantSaisi <= 0 || montantSaisi !== resteAPayer) {
      setPaymentError(
        `Montant insuffisant : le tarif officiel fixé pour la classe de ${selectedEleve.classe} est de ${formatFcfa(tarifOfficielClasse)}.`
      );
      return;
    }

    const eleveSnapshot = selectedEleve;

    launchFedaPayCheckout({
      eleve: eleveSnapshot,
      montantSaisi,
      montantExige: resteAPayer,
      tarifOfficielClasse,
      onError: (msg) => {
        setPaymentError(msg);
      },
      onComplete: async ({ completed, transaction }) => {
        if (!completed || !transaction?.id) {
          return;
        }

        const txRef = String(transaction.id);
        setIsSavingPayment(true);
        setPendingWebhookRef(txRef);
        setPaymentError('');
        setPaymentSuccess('');

        const confirmResult = await waitForWebhookPaymentConfirmation({
          eleveId: eleveSnapshot.id,
          referenceFedapay: txRef,
          maxAttempts: 15,
          intervalMs: 2000,
        });

        setIsSavingPayment(false);

        if (!confirmResult.confirmed || !confirmResult.paiement) {
          setPaymentError(
            `Transaction envoyée à FedaPay (Réf. ${txRef}). La validation officielle par le webhook serveur prend un peu plus de temps. Cliquez sur « Vérifier le statut » dans quelques instants.`
          );
          return;
        }

        setPendingWebhookRef(null);
        const refreshedEleve = confirmResult.eleve || (await getEleveById(eleveSnapshot.id)).data || eleveSnapshot;

        setSelectedEleve(refreshedEleve);
        setPaymentSuccess(
          `Paiement de ${formatFcfa(confirmResult.paiement.montant)} vérifié par le serveur et enregistré (Réf. FedaPay : ${confirmResult.paiement.reference_fedapay}).`
        );

        await loadHistory(refreshedEleve.id);

        const nextReste = Math.max(0, tarifOfficielClasse - refreshedEleve.montant_deja_paye);
        setMontantInput(nextReste > 0 ? String(nextReste) : '');

        // Ouvre immédiatement le reçu imprimable / téléchargeable
        setActiveReceipt({
          eleve: refreshedEleve,
          paiement: confirmResult.paiement,
        });
      },
    });
  };

  const handleRecheckWebhook = async () => {
    if (!selectedEleve || !pendingWebhookRef) return;
    setIsSavingPayment(true);
    setPaymentError('');
    const payRes = await getPaiementByReference(pendingWebhookRef);
    if (payRes.data && String(payRes.data.statut).toLowerCase() === 'approved') {
      const eleveRes = await getEleveById(selectedEleve.id);
      const refreshedEleve = eleveRes.data || selectedEleve;
      setSelectedEleve(refreshedEleve);
      setPendingWebhookRef(null);
      setPaymentSuccess(
        `Paiement de ${formatFcfa(payRes.data.montant)} confirmé (Réf. FedaPay : ${payRes.data.reference_fedapay}).`
      );
      await loadHistory(refreshedEleve.id);
      setActiveReceipt({ eleve: refreshedEleve, paiement: payRes.data });
    } else {
      setPaymentError(
        `Paiement (Réf. ${pendingWebhookRef}) pas encore confirmé par le webhook FedaPay. Réessayez dans quelques secondes ou vérifiez la configuration de la Edge Function.`
      );
    }
    setIsSavingPayment(false);
  };

  return (
    <div className="space-y-6">
      {/* Configuration reminder only shown if env vars are missing */}
      {(!isSupabaseConfigured || !isFedapayConfigured) && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Configuration en attente</p>
            <p>
              {!isSupabaseConfigured && (
                <span>
                  Ajoutez <code className="font-mono font-bold">VITE_SUPABASE_URL</code> et{' '}
                  <code className="font-mono font-bold">VITE_SUPABASE_ANON_KEY</code> pour activer la recherche en direct des élèves.{' '}
                </span>
              )}
              {!isFedapayConfigured && (
                <span>
                  Ajoutez <code className="font-mono font-bold">VITE_FEDAPAY_PUBLIC_KEY</code> pour ouvrir le paiement FedaPay.
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Search Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {mode === 'historique'
                ? 'Rechercher un élève pour consulter ses reçus'
                : 'Rechercher un élève'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Saisissez le matricule ou le nom complet de l’élève.
            </p>
          </div>
          {selectedEleve && (
            <button
              type="button"
              onClick={() => void refreshSelectedEleve(selectedEleve.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer self-start sm:self-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualiser le solde</span>
            </button>
          )}
        </div>

        <form onSubmit={handleManualSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ex : EDU-27-0001 ou OUEDRAOGO"
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || !isSupabaseConfigured}
            className="px-5 py-2.5 text-xs font-bold rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0 flex items-center justify-center gap-2"
          >
            {isSearching ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Recherche...</span>
              </>
            ) : (
              <span>Rechercher</span>
            )}
          </button>
        </form>

        {searchError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{searchError}</span>
          </div>
        )}

        {/* Search Results */}
        {searchResults.length > 0 && (
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {searchResults.map((eleve) => {
              const reste = Math.max(0, eleve.scolarite_totale - eleve.montant_deja_paye);
              return (
                <button
                  key={eleve.id}
                  type="button"
                  onClick={() => handleSelectEleve(eleve)}
                  className="w-full p-3.5 text-left hover:bg-emerald-50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{eleve.nom_complet}</p>
                    <p className="text-xs text-slate-500 font-mono">
                      {eleve.matricule} · {eleve.classe}
                    </p>
                  </div>
                  <div className="sm:text-right flex flex-col sm:items-end gap-1">
                    {eleve.statut_reinscription === 'EN_ATTENTE_REINSCRIPTION' && (
                      <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold uppercase">
                        Bulletin requis
                      </span>
                    )}
                    <span
                      className={`inline-block px-2.5 py-1 rounded-lg text-xs font-mono font-bold ${
                        reste === 0
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {reste === 0 ? 'Soldé' : `Reste : ${formatFcfa(reste)}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {hasSearched && searchResults.length === 0 && !isSearching && !searchError && (
          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
            Aucun élève trouvé pour « {searchQuery.trim()} ». Vérifiez l’orthographe ou le matricule.
          </p>
        )}
      </div>

      {/* Selected Student & Payment Form */}
      {selectedEleve && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Student financial summary */}
          <div className={`${mode === 'historique' ? 'lg:col-span-12' : 'lg:col-span-5'} bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5`}>
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                    Dossier Élève
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900 mt-1">
                    {selectedEleve.nom_complet}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    Matricule : {selectedEleve.matricule} · Classe : {selectedEleve.classe}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400" />
                Classe : <strong className="text-slate-900">{selectedEleve.classe}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                Téléphone parent :{' '}
                <strong className="font-mono text-slate-900">
                  {selectedEleve.telephone_parent || 'Non renseigné'}
                </strong>
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 font-medium">Progression du règlement</span>
                <span className="font-mono font-bold text-slate-900">{pctPaye}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-500"
                  style={{ width: `${pctPaye}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <span className="text-[11px] text-slate-500 block">
                  {officialTarif ? `Tarif officiel ${officialTarif.niveau}` : 'Scolarité totale'}
                </span>
                <span className="text-sm font-mono font-extrabold text-slate-900 block mt-0.5">
                  {isLoadingTarif ? '...' : formatFcfa(tarifOfficielClasse)}
                </span>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                <span className="text-[11px] text-emerald-700 block">Déjà payé</span>
                <span className="text-sm font-mono font-extrabold text-emerald-800 block mt-0.5">
                  {formatFcfa(selectedEleve.montant_deja_paye)}
                </span>
              </div>
              <div
                className={`border rounded-xl p-3 ${
                  resteAPayer === 0
                    ? 'bg-emerald-50 border-emerald-200'
                    : 'bg-amber-50 border-amber-200'
                }`}
              >
                <span
                  className={`text-[11px] block ${
                    resteAPayer === 0 ? 'text-emerald-700' : 'text-amber-800'
                  }`}
                >
                  Reste à payer
                </span>
                <span
                  className={`text-sm font-mono font-extrabold block mt-0.5 ${
                    resteAPayer === 0 ? 'text-emerald-800' : 'text-amber-900'
                  }`}
                >
                  {formatFcfa(resteAPayer)}
                </span>
              </div>
            </div>
          </div>

          {/* Right: FedaPay Checkout Form */}
          {mode !== 'historique' && (
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 shadow-sm space-y-5">
              <div className="border-b border-slate-100 pb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Paiement sécurisé avec FedaPay
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Mobile Money (Orange, Moov, MTN, Wave) ou Carte bancaire en FCFA (XOF).
                  </p>
                </div>
                <ShieldCheck className="w-6 h-6 text-emerald-700 shrink-0" />
              </div>

              {paymentSuccess && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{paymentSuccess}</span>
                </div>
              )}

              {paymentError && (
                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{paymentError}</span>
                </div>
              )}

              {isAwaitingReenrollment ? (
                <PendingReenrollmentBulletinCard
                  eleve={selectedEleve}
                  tarifOfficielClasse={tarifOfficielClasse}
                  parentAccount={parentAccount}
                  onParentAuthenticated={onParentAuthenticated}
                  onRefreshStatus={() => void refreshSelectedEleve(selectedEleve.id)}
                />
              ) : resteAPayer === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    Scolarité entièrement soldée
                  </h3>
                  <p className="text-xs text-slate-600 max-w-sm mx-auto">
                    Aucun solde restant pour {selectedEleve.nom_complet}. Vous pouvez consulter ou retélécharger vos reçus ci-dessous.
                  </p>
                </div>
              ) : (
                <form onSubmit={handlePayWithFedaPay} className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        Montant officiel exigible (FCFA)
                      </label>
                      <span className="text-xs text-emerald-800 font-bold font-mono">
                        Fixé : {formatFcfa(resteAPayer)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 mb-3">
                      <button
                        type="button"
                        onClick={() => {
                          setMontantInput(String(resteAPayer));
                          setPaymentError('');
                        }}
                        className="px-3.5 py-2 text-xs font-bold rounded-lg border cursor-pointer transition-colors bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300"
                      >
                        Appliquer le tarif officiel {selectedEleve.classe} : {formatFcfa(resteAPayer)}
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        min={resteAPayer}
                        max={resteAPayer}
                        step={1}
                        required
                        value={montantInput}
                        onChange={(e) => {
                          setMontantInput(e.target.value);
                          setPaymentError('');
                        }}
                        placeholder={String(resteAPayer)}
                        className={`w-full pl-4 pr-16 py-3 text-lg font-mono font-extrabold text-slate-900 rounded-xl border focus:outline-none focus:ring-2 ${
                          montantValidationError
                            ? 'border-rose-500 bg-rose-50/40 focus:ring-rose-500 focus:border-rose-500'
                            : 'border-slate-300 focus:ring-emerald-600 focus:border-emerald-600'
                        }`}
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold font-mono text-slate-500">
                        FCFA
                      </span>
                    </div>

                    {montantValidationError && (
                      <div className="mt-2.5 p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-bold text-rose-800 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{montantValidationError}</span>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isPaymentBlocked}
                    className="w-full py-3.5 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    {isSavingPayment ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Vérification sécurisée FedaPay en cours...</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>
                          Payer {Number(montantInput) > 0 ? formatFcfa(Number(montantInput)) : ''} avec FedaPay
                        </span>
                      </>
                    )}
                  </button>

                  {pendingWebhookRef && !isSavingPayment && (
                    <button
                      type="button"
                      onClick={() => void handleRecheckWebhook()}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Vérifier le statut de la transaction ({pendingWebhookRef})</span>
                    </button>
                  )}
                </form>
              )}
            </div>
          )}

          {/* Full width: Payment History from Supabase `paiements` */}
          <div className="lg:col-span-12 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-emerald-700" />
                <h3 className="text-base font-bold text-slate-900">
                  Historique des paiements &amp; Reçus ({paiements.length})
                </h3>
              </div>
              {isLoadingHistory && <RefreshCw className="w-4 h-4 animate-spin text-slate-400" />}
            </div>

            {paiements.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-xl border border-slate-200">
                Aucun paiement enregistré pour {selectedEleve.nom_complet} pour le moment.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-[11px]">
                    <tr>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Référence FedaPay</th>
                      <th className="py-2.5 px-4">Statut</th>
                      <th className="py-2.5 px-4 text-right">Montant</th>
                      <th className="py-2.5 px-4 text-right">Reçu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paiements.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {new Date(p.created_at).toLocaleString('fr-FR', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">
                          {p.reference_fedapay}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] uppercase">
                            {p.statut}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-extrabold text-emerald-800 whitespace-nowrap">
                          {formatFcfa(p.montant)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setActiveReceipt({ eleve: selectedEleve, paiement: p })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Reçu / PDF</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <FedapayReceiptModal
        eleve={activeReceipt?.eleve || null}
        paiement={activeReceipt?.paiement || null}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
};
