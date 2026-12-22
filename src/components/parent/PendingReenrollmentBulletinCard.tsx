import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  FileCheck,
  AlertCircle,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Send,
  LogIn,
} from 'lucide-react';
import { ParentAccount } from '../../types';
import {
  type EleveRecord,
  getPendingBulletinRequestForEleve,
} from '../../lib/supabase';
import { SchoolStore } from '../../services/store';
import { SupabaseSyncService } from '../../services/supabaseClient';
import { SyncService } from '../../services/sync';
import { ParentAuthCard } from './ParentAuthCard';

async function optimizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Lecture impossible'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image invalide'));
      img.onload = () => {
        const maxDim = 1400;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(typeof reader.result === 'string' ? reader.result : '');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      resolve(typeof e.target?.result === 'string' ? e.target.result : '');
    };
    reader.onerror = () => reject(new Error('Lecture du fichier impossible'));
    reader.readAsDataURL(file);
  });
}

function formatFcfa(value: number): string {
  return `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} FCFA`;
}

interface PendingReenrollmentBulletinCardProps {
  eleve: EleveRecord;
  tarifOfficielClasse: number;
  parentAccount?: ParentAccount | null;
  onParentAuthenticated?: (parent: ParentAccount) => void;
  onRefreshStatus: () => void;
}

export const PendingReenrollmentBulletinCard: React.FC<PendingReenrollmentBulletinCardProps> = ({
  eleve,
  tarifOfficielClasse,
  parentAccount,
  onParentAuthenticated,
  onRefreshStatus,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showAuthCard, setShowAuthCard] = useState(false);

  const [checkingPending, setCheckingPending] = useState(true);
  const [pendingRequest, setPendingRequest] = useState<{
    id: string;
    date_demande: string;
    bulletin_nom_fichier?: string | null;
  } | null>(null);

  const [fileName, setFileName] = useState('');
  const [storageUrl, setStorageUrl] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState('');
  const [previewIsPdf, setPreviewIsPdf] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Split fallback name when nom/prenom columns aren't separated
  const nameParts = eleve.nom_complet.trim().split(/\s+/);
  const displayNom = eleve.nom || nameParts[0] || '';
  const displayPrenom = eleve.prenom || nameParts.slice(1).join(' ');
  const decisionLabel =
    eleve.statut_fin_annee === 'REDOUBLANT' ? 'REDOUBLANT' : 'PASSANT';

  useEffect(() => {
    let cancelled = false;
    setCheckingPending(true);
    setErrorMsg('');
    setSuccessMsg('');
    void (async () => {
      const res = await getPendingBulletinRequestForEleve(eleve.id, eleve.matricule);
      if (!cancelled) {
        setPendingRequest(res.data || null);
        setCheckingPending(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eleve.id, eleve.matricule]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!parentAccount) {
      setShowAuthCard(true);
      setErrorMsg('Veuillez d’abord vous connecter à votre espace parent pour téléverser le bulletin.');
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setErrorMsg('Format invalide : veuillez sélectionner une photo (JPG/PNG) ou un fichier PDF.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Fichier trop volumineux (maximum 10 Mo).');
      return;
    }

    setIsUploading(true);
    try {
      const dataUrl = isImage ? await optimizeImageToDataUrl(file) : await readFileAsDataUrl(file);
      setPreviewDataUrl(dataUrl);
      setPreviewIsPdf(isPdf);
      setFileName(file.name);

      const uploadRes = await SupabaseSyncService.uploadDocument({
        fileName: file.name,
        mimeType: isImage ? 'image/jpeg' : file.type || 'application/pdf',
        base64Data: dataUrl,
        docType: 'bulletin',
      });

      if (!uploadRes.ok || !uploadRes.url) {
        setStorageUrl('');
        setErrorMsg(uploadRes.error || 'Échec du téléversement du bulletin dans le coffre sécurisé.');
      } else {
        setStorageUrl(uploadRes.url);
      }
    } catch (err) {
      setStorageUrl('');
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du traitement du fichier.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmitBulletin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!parentAccount) {
      setShowAuthCard(true);
      setErrorMsg('Veuillez vous connecter avant d’envoyer le bulletin au secrétariat.');
      return;
    }
    if (!storageUrl || !fileName) {
      setErrorMsg('Veuillez téléverser la photo ou le PDF du bulletin de fin d’année.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await SchoolStore.addAdmissionRequestAsync({
        eleveId: eleve.id,
        typeDemande: 'ANCIEN_ELEVE',
        estNouveauTransfert: false,
        nomEnfant: displayNom.toUpperCase(),
        prenomEnfant: displayPrenom,
        dateNaissance: '',
        classeDemandee: eleve.classe,
        classeAnterieure: eleve.classe_precedente || undefined,
        anneeScolaire: eleve.annee_scolaire || '2027-2028',
        nomParent: eleve.nom_parent || parentAccount.nomComplet,
        telephoneParent: eleve.telephone_parent || parentAccount.telephone,
        emailParent: parentAccount.email,
        adresse: '',
        parentCompteId: parentAccount.id,
        decisionBulletin: eleve.statut_fin_annee === 'REDOUBLANT' ? 'REDOUBLEMENT' : 'PASSAGE',
        moyenneAnnuelle:
          eleve.moyenne_annuelle !== null && eleve.moyenne_annuelle !== undefined
            ? Number(eleve.moyenne_annuelle)
            : undefined,
        motifVenue: 'RAPPROCHEMENT',
        descriptionVenue: `Réinscription annuelle (bulletin transmis depuis Paiement Scolarité) — ${decisionLabel}`,
        bulletinNomFichier: fileName,
        bulletinUrl: storageUrl,
        matriculeAttribue: eleve.matricule,
        montantDon: 0,
      });

      void SyncService.synchroniserMaintenant();
      setPendingRequest({
        id: result.request.id,
        date_demande: result.request.dateDemande,
        bulletin_nom_fichier: fileName,
      });
      setSuccessMsg(
        result.synced
          ? 'Votre bulletin a bien été transmis au secrétariat. Le paiement sera débloqué dès validation.'
          : 'Bulletin enregistré localement et en attente de synchronisation. Le paiement sera débloqué dès validation.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Impossible d'envoyer le bulletin au secrétariat."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Locked Banner */}
      <div className="p-4 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-950 flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-amber-200 text-amber-900 flex items-center justify-center shrink-0">
          <Lock className="w-5 h-5" />
        </div>
        <div className="text-xs leading-relaxed">
          <p className="font-extrabold text-sm text-amber-950">
            Paiement bloqué en attente de validation du bulletin
          </p>
          <p className="mt-1">
            Réinscription annuelle : veuillez téléverser la photo de votre bulletin de fin d'année pour validation par le secrétariat avant de procéder au paiement.
          </p>
        </div>
      </div>

      {/* Pre-filled student sheet */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Nom</span>
          <span className="font-bold text-slate-900">{displayNom || '—'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Prénom</span>
          <span className="font-bold text-slate-900">{displayPrenom || '—'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Matricule</span>
          <span className="font-mono font-bold text-slate-900">{eleve.matricule}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Classe précédente</span>
          <span className="font-semibold text-slate-800">{eleve.classe_precedente || 'Non précisée'}</span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Décision</span>
          <span
            className={`inline-block mt-0.5 px-2 py-0.5 rounded font-bold text-[10px] ${
              decisionLabel === 'PASSANT'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-amber-100 text-amber-900'
            }`}
          >
            {decisionLabel}
            {eleve.moyenne_annuelle !== null && eleve.moyenne_annuelle !== undefined
              ? ` · ${eleve.moyenne_annuelle}/20`
              : ''}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Nouvelle classe</span>
          <span className="font-extrabold text-emerald-800">{eleve.classe}</span>
        </div>
        <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-200 flex items-center justify-between">
          <span className="font-semibold text-slate-700">Tarif officiel à payer après validation</span>
          <span className="text-sm font-mono font-extrabold text-slate-900">
            {formatFcfa(tarifOfficielClasse)}
          </span>
        </div>
      </div>

      {/* Pending request status OR Upload form */}
      {checkingPending ? (
        <div className="py-5 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
          <span>Vérification du dossier de réinscription...</span>
        </div>
      ) : pendingRequest ? (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-3">
          <div className="flex items-start gap-2.5">
            <Clock className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold text-sm">
                Bulletin transmis — en attente de validation par le secrétariat
              </p>
              <p className="text-emerald-800 mt-0.5">
                Fichier : <strong className="font-mono">{pendingRequest.bulletin_nom_fichier || 'Bulletin déposé'}</strong> · Réf :{' '}
                <strong className="font-mono">{pendingRequest.id}</strong>
              </p>
              <p className="text-emerald-700 mt-1">
                Dès que le secrétariat aura validé votre bulletin, vous recevrez un message et le bouton <strong>Payer avec FedaPay</strong> sera automatiquement débloqué.
              </p>
            </div>
          </div>
          {successMsg && (
            <div className="p-2.5 rounded-lg bg-white border border-emerald-200 text-emerald-900 font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}
          <button
            type="button"
            onClick={onRefreshStatus}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualiser le statut de validation</span>
          </button>
        </div>
      ) : !parentAccount ? (
        <div className="space-y-3">
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <LogIn className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
              <p>
                <strong>Connexion parent requise</strong> pour déposer le bulletin en toute sécurité dans le coffre privé de l’école et recevoir la notification de validation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAuthCard((v) => !v)}
              className="px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-600 text-white font-bold shrink-0 cursor-pointer"
            >
              {showAuthCard ? 'Masquer' : 'Se connecter / Créer un compte'}
            </button>
          </div>
          {showAuthCard && onParentAuthenticated && (
            <ParentAuthCard onAuthenticated={onParentAuthenticated} />
          )}
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmitBulletin(e)} className="space-y-4">
          <div
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
              storageUrl
                ? 'border-emerald-400 bg-emerald-50/40'
                : 'border-slate-300 hover:border-emerald-500 hover:bg-slate-50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,application/pdf"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />
            {isUploading ? (
              <div className="flex flex-col items-center gap-2 text-xs text-slate-600">
                <RefreshCw className="w-6 h-6 animate-spin text-emerald-700" />
                <span>Téléversement sécurisé du bulletin...</span>
              </div>
            ) : storageUrl ? (
              <div className="space-y-2.5">
                {previewDataUrl && !previewIsPdf ? (
                  <img
                    src={previewDataUrl}
                    alt="Aperçu du bulletin"
                    className="max-h-48 mx-auto rounded-lg border border-emerald-200 object-contain shadow-sm"
                  />
                ) : (
                  <FileCheck className="w-8 h-8 text-emerald-700 mx-auto" />
                )}
                <p className="text-xs font-bold text-emerald-900">
                  {fileName} — prêt à envoyer au secrétariat
                </p>
                <span className="inline-block text-[11px] text-emerald-700 underline">
                  Cliquez pour remplacer le fichier
                </span>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-xs font-bold text-slate-900">
                  Téléverser la photo ou le PDF du bulletin de fin d’année
                </p>
                <p className="text-[11px] text-slate-500">
                  Formats acceptés : JPG, PNG, PDF (max 10 Mo)
                </p>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!storageUrl || isUploading || isSubmitting}
            className="w-full py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Envoi au secrétariat...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Envoyer le bulletin pour validation</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled
            className="w-full py-3 px-4 rounded-xl bg-slate-200 text-slate-500 font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Payer {formatFcfa(tarifOfficielClasse)} avec FedaPay (verrouillé jusqu’à validation)</span>
          </button>
        </form>
      )}
    </div>
  );
};
