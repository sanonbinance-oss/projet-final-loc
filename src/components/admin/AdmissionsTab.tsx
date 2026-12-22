import React, { useState } from 'react';
import { 
  Check, 
  X, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  UserPlus, 
  Search, 
  Filter, 
  Calendar, 
  Phone, 
  MapPin,
  AlertCircle,
  FileCheck,
  HeartHandshake,
  School,
  FileText,
  Eye,
  FileSearch,
  RefreshCw
} from 'lucide-react';
import { AdmissionRequest, Student } from '../../types';
import { SchoolStore } from '../../services/store';
import { SyncService } from '../../services/sync';
import { DocumentViewerModal } from './DocumentViewerModal';

interface AdmissionsTabProps {
  admissions: AdmissionRequest[];
  onAdmissionAccepted: (student: Student) => void;
  onGoToCashDesk: (studentId: string) => void;
}

export const AdmissionsTab: React.FC<AdmissionsTabProps> = ({
  admissions,
  onAdmissionAccepted,
  onGoToCashDesk,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | 'en_attente' | 'anciens' | 'accepte' | 'refuse'>('all');
  const [search, setSearch] = useState('');
  const [viewDetailsAdmission, setViewDetailsAdmission] = useState<AdmissionRequest | null>(null);
  const [inspectingAdmission, setInspectingAdmission] = useState<AdmissionRequest | null>(null);
  const [motifRefus, setMotifRefus] = useState('');
  const [refusalModalId, setRefusalModalId] = useState<string | null>(null);
  const [acceptedStudent, setAcceptedStudent] = useState<Student | null>(null);
  const [acceptedMeta, setAcceptedMeta] = useState<{ synced: boolean; messageSent: boolean; error?: string } | null>(null);
  const [isAcceptingId, setIsAcceptingId] = useState<string | null>(null);
  const [rejectedFeedback, setRejectedFeedback] = useState<{ childName: string; motif: string } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isReturningReq = (req: AdmissionRequest) =>
    req.typeDemande === 'ANCIEN_ELEVE' || req.estNouveauTransfert === false;

  const filtered = admissions.filter((req) => {
    if (filterStatus === 'anciens' && !isReturningReq(req)) return false;
    if (filterStatus !== 'all' && filterStatus !== 'anciens' && req.statut !== filterStatus) return false;
    if (search.trim() === '') return true;
    const q = search.toLowerCase();
    return (
      req.nomEnfant.toLowerCase().includes(q) ||
      req.prenomEnfant.toLowerCase().includes(q) ||
      req.classeDemandee.toLowerCase().includes(q) ||
      (req.classeAnterieure && req.classeAnterieure.toLowerCase().includes(q)) ||
      req.nomParent.toLowerCase().includes(q) ||
      req.telephoneParent.includes(q) ||
      (req.etablissementOrigine && req.etablissementOrigine.toLowerCase().includes(q))
    );
  });

  const pendingCount = admissions.filter((a) => a.statut === 'en_attente').length;
  const returningCount = admissions.filter(isReturningReq).length;
  const acceptedCount = admissions.filter((a) => a.statut === 'accepte').length;
  const rejectedCount = admissions.filter((a) => a.statut === 'refuse').length;

  const handleRefreshAdmissions = async () => {
    setIsRefreshing(true);
    try {
      await SyncService.synchroniserMaintenant();
    } finally {
      setTimeout(() => setIsRefreshing(false), 300);
    }
  };

  const handleAccept = async (req: AdmissionRequest) => {
    if (isAcceptingId) return;
    setIsAcceptingId(req.id);
    try {
      const res = await SchoolStore.acceptAdmissionAsync(req.id);
      if (res.student) {
        setAcceptedStudent(res.student);
        setAcceptedMeta({ synced: res.synced, messageSent: res.messageSent, error: res.error });
        onAdmissionAccepted(res.student);
      }
    } finally {
      setIsAcceptingId(null);
    }
  };

  const handleConfirmRefuse = () => {
    if (!refusalModalId) return;
    const req = admissions.find((a) => a.id === refusalModalId);
    const finalMotif = motifRefus.trim() || 'Bulletin non conforme ou places indisponibles dans cette classe.';
    SchoolStore.rejectAdmission(refusalModalId, finalMotif);
    if (req) {
      setRejectedFeedback({
        childName: `${req.prenomEnfant} ${req.nomEnfant}`,
        motif: finalMotif,
      });
    }
    setRefusalModalId(null);
    setMotifRefus('');
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & KPI summary */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Demandes d'Admission & Bulletins
          </h2>
        </div>

        {/* Filter & Refresh buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleRefreshAdmissions}
            disabled={isRefreshing}
            className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            title="Forcer la réception des nouvelles demandes envoyées par les parents"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Actualisation...' : 'Actualiser'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              onClick={() => setFilterStatus('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                filterStatus === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Toutes ({admissions.length})
            </button>
            <button
              onClick={() => setFilterStatus('en_attente')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                filterStatus === 'en_attente'
                  ? 'bg-white text-amber-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>En attente</span>
              {pendingCount > 0 && (
                <span className="px-1.5 py-0.2 bg-amber-200 text-amber-900 rounded-full text-[10px]">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setFilterStatus('anciens')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1 ${
                filterStatus === 'anciens'
                  ? 'bg-white text-indigo-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Anciens Élèves ({returningCount})</span>
            </button>
            <button
              onClick={() => setFilterStatus('accepte')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                filterStatus === 'accepte'
                  ? 'bg-white text-emerald-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Acceptées ({acceptedCount})
            </button>
            <button
              onClick={() => setFilterStatus('refuse')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                filterStatus === 'refuse'
                  ? 'bg-white text-rose-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Refusées ({rejectedCount})
            </button>
          </div>
        </div>
      </div>

      {/* Success Notification if student just created */}
      {acceptedStudent && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <div>
              <p className="font-bold text-emerald-950">
                Bulletin / dossier validé · Paiement parent débloqué (0 FCFA encaissé)
              </p>
              <p className="text-emerald-800">
                Matricule : <strong className="font-mono">{acceptedStudent.matricule}</strong> · {acceptedStudent.prenom} {acceptedStudent.nom} ({acceptedStudent.classe}) · Statut : <strong className="uppercase">{acceptedStudent.statutReinscription || 'REINSCRIT'}</strong> · Scolarité due :{' '}
                <strong className="font-mono">{acceptedStudent.scolariteTotale.toLocaleString('fr-FR')} FCFA</strong>
                {acceptedMeta?.messageSent ? ' · Notification envoyée au parent.' : ''}
                {acceptedMeta && !acceptedMeta.synced && acceptedMeta.error
                  ? ` · Synchro en attente : ${acceptedMeta.error}`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onGoToCashDesk(acceptedStudent.id)}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-white cursor-pointer shadow-sm whitespace-nowrap"
            >
              Encaisser au guichet (si sur place)
            </button>
            <button
              onClick={() => {
                setAcceptedStudent(null);
                setAcceptedMeta(null);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Refusal confirmation feedback */}
      {rejectedFeedback && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <XCircle className="w-5 h-5 text-rose-700 shrink-0" />
            <div>
              <p className="font-bold text-rose-950">
                Dossier de {rejectedFeedback.childName} refusé
              </p>
              <p className="text-rose-800">
                Motif : <span className="italic">« {rejectedFeedback.motif} »</span>
              </p>
            </div>
          </div>
          <button
            onClick={() => setRejectedFeedback(null)}
            className="p-1.5 text-rose-400 hover:text-rose-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex items-center gap-3">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher par élève, classe, école d'origine ou parent..."
          className="w-full text-xs text-slate-800 placeholder-slate-400 focus:outline-none"
        />
      </div>

      {/* Table of Admissions */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs">
            Aucune demande d'admission ne correspond à ce filtre.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 font-semibold uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Date & Réf</th>
                  <th className="py-3 px-4">Élève & Classe</th>
                  <th className="py-3 px-4">Bulletin T3 & Décision</th>
                  <th className="py-3 px-4">École d'origine & Raison de venue</th>
                  <th className="py-3 px-4">Don prévu</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4 text-right">Actions Secrétariat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((req) => {
                  const dateStr = new Date(req.dateDemande).toLocaleDateString('fr-FR', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                        <span className="font-bold text-slate-800 block">{req.id}</span>
                        <span>{dateStr}</span>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">
                            {req.nomEnfant} {req.prenomEnfant}
                          </span>
                          {isReturningReq(req) && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold uppercase">
                              Ancien Élève
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-slate-500 flex-wrap">
                          <span className="font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.2 rounded border border-emerald-100">
                            {req.classeAnterieure ? `${req.classeAnterieure} → ${req.classeDemandee}` : req.classeDemandee}
                          </span>
                          {req.matriculeAttribue && (
                            <span className="font-mono text-[10px] font-bold text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded">
                              {req.matriculeAttribue}
                            </span>
                          )}
                          {req.dateNaissance && <span>Né(e) {req.dateNaissance}</span>}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`inline-block font-semibold px-2 py-0.5 rounded text-[11px] ${
                          req.decisionBulletin === 'PASSAGE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.decisionBulletin === 'REDOUBLEMENT'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-blue-100 text-blue-900'
                        }`}>
                          {req.decisionBulletin === 'PASSAGE'
                            ? 'Passage en classe sup.'
                            : req.decisionBulletin === 'REDOUBLEMENT'
                            ? 'Redoublement de classe'
                            : 'Nouveau cycle'}
                        </span>
                        {req.moyenneAnnuelle ? (
                          <span className="block font-mono text-[11px] text-slate-600 mt-1">
                            Moyenne : <strong>{req.moyenneAnnuelle} / 20</strong>
                          </span>
                        ) : null}
                        <span className="block text-[10px] text-slate-400 font-mono truncate max-w-[160px]">
                          Bull : {req.bulletinNomFichier || 'Bulletin.pdf'}
                        </span>
                        {req.extraitNaissanceNomFichier && (
                          <span className="block text-[10px] text-emerald-700 font-mono truncate max-w-[160px]">
                            Ext : {req.extraitNaissanceNomFichier}
                          </span>
                        )}
                        <button
                          onClick={() => setInspectingAdmission(req)}
                          className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold cursor-pointer transition-colors shadow-2xs"
                          title="Ouvrir le bulletin et l'extrait de naissance dans le visualiseur"
                        >
                          <Eye className="w-3 h-3" />
                          <span>
                            {req.extraitNaissanceNomFichier ? 'Bulletin + Extrait' : 'Examiner le document'}
                          </span>
                        </button>
                      </td>

                      <td className="py-3.5 px-4 max-w-xs text-slate-700">
                        <span className="font-medium text-slate-900 block truncate">
                          {req.etablissementOrigine || 'Ancien établissement'}
                        </span>
                        <span className="text-[11px] text-slate-500 block">
                          Parent: {req.nomParent} ({req.telephoneParent})
                        </span>
                        {req.descriptionVenue && (
                          <p className="text-[11px] italic text-slate-600 mt-1 line-clamp-2">
                            « {req.descriptionVenue} »
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-mono font-bold text-purple-900">
                        {req.montantDon > 0 ? (
                          <span className="bg-purple-50 border border-purple-200 px-2 py-0.5 rounded text-[11px] inline-flex items-center gap-1">
                            <HeartHandshake className="w-3 h-3 text-purple-700" />
                            {req.montantDon.toLocaleString('fr-FR')} F
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">0 F</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        {req.statut === 'en_attente' && (
                          <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full font-semibold">
                            <Clock className="w-3 h-3" /> En attente
                          </span>
                        )}
                        {req.statut === 'accepte' && (
                          <div>
                            <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Acceptée
                            </span>
                            {req.matriculeAttribue && (
                              <span className="font-mono text-[10px] text-slate-500 block mt-1">
                                Matr: {req.matriculeAttribue}
                              </span>
                            )}
                          </div>
                        )}
                        {req.statut === 'refuse' && (
                          <div>
                            <span className="inline-flex items-center gap-1 text-rose-800 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full font-semibold">
                              <XCircle className="w-3 h-3" /> Refusée
                            </span>
                            {req.motifRefus && (
                              <p className="text-[10px] text-rose-700 italic mt-1 max-w-[160px] line-clamp-2" title={req.motifRefus}>
                                « {req.motifRefus} »
                              </p>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        {req.statut === 'en_attente' ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setInspectingAdmission(req)}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-semibold transition-colors flex items-center gap-1 cursor-pointer text-xs"
                              title="Ouvrir le bulletin avant de valider"
                            >
                              <FileSearch className="w-3.5 h-3.5 text-indigo-600" />
                              <span>Examiner</span>
                            </button>
                            <button
                              onClick={() => void handleAccept(req)}
                              disabled={isAcceptingId === req.id}
                              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-semibold transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm text-xs whitespace-nowrap"
                              title={
                                isReturningReq(req)
                                  ? "Valider le bulletin, passer l'élève en REINSCRIT et débloquer le paiement parent (0 FCFA encaissé)"
                                  : "Valider l'inscription, attribuer le matricule et autoriser le parent à payer (0 FCFA encaissé)"
                              }
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>
                                {isAcceptingId === req.id
                                  ? 'Validation...'
                                  : isReturningReq(req)
                                  ? 'Valider le bulletin'
                                  : 'Valider'}
                              </span>
                            </button>
                            <button
                              onClick={() => setRefusalModalId(req.id)}
                              className="px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                              title="Refuser la demande"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : req.statut === 'accepte' ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setInspectingAdmission(req)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 rounded-md cursor-pointer"
                            >
                              Voir bulletin
                            </button>
                            <span className="text-[11px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              Validé
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setInspectingAdmission(req)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 rounded-md cursor-pointer"
                            >
                              Voir bulletin
                            </button>
                            <span className="text-[11px] text-rose-700 font-bold bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                              Refusé
                            </span>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Refusal Modal */}
      {refusalModalId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span>Refuser la Demande & Notifier le Parent</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Le motif rédigé ci-dessous sera envoyé directement dans l'onglet <strong>Messages</strong> de l'interface du parent.
                </p>
              </div>
              <button
                onClick={() => {
                  setRefusalModalId(null);
                  setMotifRefus('');
                }}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Bulletin non conforme ou illisible',
                'Plus de place disponible dans cette classe',
                'Moyenne annuelle insuffisante',
                'Document incomplet (cachet manquant)',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMotifRefus(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    motifRefus === preset
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-rose-300'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={motifRefus}
              onChange={(e) => setMotifRefus(e.target.value)}
              placeholder="Écrivez ici le motif détaillé pour le parent (ex: Bulletin non conforme, plus de place en 6ème...)..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500"
            ></textarea>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setRefusalModalId(null);
                  setMotifRefus('');
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Annuler
              </button>
              <button
                onClick={handleConfirmRefuse}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white cursor-pointer shadow-sm"
              >
                Refuser & Envoyer le message
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Document & Bulletin Inspection Viewer */}
      <DocumentViewerModal
        isOpen={!!inspectingAdmission}
        admission={inspectingAdmission}
        onClose={() => setInspectingAdmission(null)}
        onAccept={(adm) => {
          void handleAccept(adm);
          setInspectingAdmission(null);
        }}
        onReject={(adm, motif) => {
          const cleanMotif = motif.trim() || 'Bulletin non conforme ou places indisponibles.';
          SchoolStore.rejectAdmission(adm.id, cleanMotif);
          setRejectedFeedback({
            childName: `${adm.prenomEnfant} ${adm.nomEnfant}`,
            motif: cleanMotif,
          });
          setInspectingAdmission(null);
        }}
      />
    </div>
  );
};
