import React, { useEffect, useState } from 'react';
import {
  Upload,
  FileCheck,
  CheckCircle2,
  AlertCircle,
  Send,
  RefreshCw,
  Clock,
  XCircle,
  ArrowRight,
  GraduationCap,
  Image as ImageIcon,
  Mail,
} from 'lucide-react';
import {
  AcademicDecision,
  AdmissionRequest,
  ParentAccount,
  TuitionTariff,
} from '../../types';
import { CURRENT_SCHOOL_YEAR, SchoolStore } from '../../services/store';
import { SupabaseSyncService } from '../../services/supabaseClient';
import { SyncService } from '../../services/sync';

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

const DEFAULT_CLASSES = [
  '6ème',
  '5ème',
  '4ème',
  '3ème',
  '2nde A',
  '2nde C',
  '1ère A',
  '1ère D',
  'Tle A',
  'Tle D',
  'BEP 1',
  'BEP 2',
  'Bac Pro 1',
  'Bac Pro 2',
  "C'",
  "D'",
];

interface ReturningStudentFormProps {
  parentAccount: ParentAccount;
  admissions: AdmissionRequest[];
  tarifs: TuitionTariff[];
  onGoToMessages: () => void;
  onGoToPayMatricule: (matricule: string) => void;
}

export const ReturningStudentForm: React.FC<ReturningStudentFormProps> = ({
  parentAccount,
  admissions,
  tarifs,
  onGoToMessages,
  onGoToPayMatricule,
}) => {
  const classOptions =
    tarifs.length > 0 ? tarifs.map((t) => t.niveau) : DEFAULT_CLASSES;

  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [classeAnterieure, setClasseAnterieure] = useState(classOptions[0] || '6ème');
  const [classeVisee, setClasseVisee] = useState(classOptions[1] || classOptions[0] || '5ème');
  const [moyenneAnnuelle, setMoyenneAnnuelle] = useState('');
  const [decisionBulletin, setDecisionBulletin] = useState<AcademicDecision>('PASSAGE');
  const [telephoneParent, setTelephoneParent] = useState(parentAccount.telephone || '');
  const [matriculeExistant, setMatriculeExistant] = useState('');

  const [bulletinFileName, setBulletinFileName] = useState('');
  const [bulletinStorageUrl, setBulletinStorageUrl] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState('');
  const [previewIsPdf, setPreviewIsPdf] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedReq, setSubmittedReq] = useState<AdmissionRequest | null>(null);

  useEffect(() => {
    setTelephoneParent((prev) => prev || parentAccount.telephone || '');
  }, [parentAccount.telephone]);

  const targetTarif =
    tarifs.find((t) => t.niveau.toLowerCase() === classeVisee.toLowerCase()) ||
    SchoolStore.getTarifForClass(classeVisee, CURRENT_SCHOOL_YEAR);

  const returningRequests = admissions.filter(
    (a) =>
      a.parentCompteId === parentAccount.id &&
      (a.typeDemande === 'ANCIEN_ELEVE' || a.estNouveauTransfert === false)
  );

  const handleBulletinChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    const maxBytes = 4 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError(`Le fichier « ${file.name} » dépasse 4 Mo. Veuillez le compresser avant l’envoi.`);
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setError('Format non pris en charge. Choisissez une photo (JPG, PNG, WEBP) ou un PDF.');
      return;
    }

    setIsUploading(true);
    setBulletinFileName(file.name);
    setPreviewIsPdf(isPdf);
    try {
      const dataUrl = isImage
        ? await optimizeImageToDataUrl(file)
        : await readFileAsDataUrl(file);
      setPreviewDataUrl(dataUrl);

      const uploadRes = await SupabaseSyncService.uploadDocument({
        fileName: file.name,
        mimeType: isImage ? 'image/jpeg' : 'application/pdf',
        base64Data: dataUrl,
        docType: 'bulletin',
      });

      if (uploadRes.ok && uploadRes.url) {
        setBulletinStorageUrl(uploadRes.url);
      } else {
        setBulletinStorageUrl('');
        setError(
          uploadRes.error ||
            "Échec du téléversement sécurisé dans Supabase Storage (bucket 'documents'). Vérifiez votre connexion."
        );
      }
    } catch {
      setBulletinStorageUrl('');
      setPreviewDataUrl('');
      setError('Impossible de lire ou préparer la photo du bulletin.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isUploading) return;
    setError('');

    if (!nom.trim() || !prenom.trim()) {
      setError("Veuillez saisir le nom et le prénom de l'élève.");
      return;
    }
    if (!telephoneParent.trim() || telephoneParent.replace(/\D/g, '').length < 8) {
      setError('Veuillez saisir un numéro de téléphone parent valide.');
      return;
    }
    const parsedAvg = Number(moyenneAnnuelle.replace(',', '.'));
    if (!moyenneAnnuelle.trim() || !Number.isFinite(parsedAvg) || parsedAvg < 0 || parsedAvg > 20) {
      setError('Veuillez saisir une moyenne annuelle valide entre 0 et 20.');
      return;
    }
    if (!bulletinStorageUrl) {
      setError('Veuillez téléverser la photo ou le scan du bulletin de l’année écoulée.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await SchoolStore.addAdmissionRequestAsync({
        parentCompteId: parentAccount.id,
        nomEnfant: nom.trim().toUpperCase(),
        prenomEnfant: prenom.trim(),
        dateNaissance: '',
        classeDemandee: classeVisee,
        classeAnterieure,
        typeDemande: 'ANCIEN_ELEVE',
        estNouveauTransfert: false,
        nomParent: parentAccount.nomComplet,
        telephoneParent: telephoneParent.trim(),
        emailParent: parentAccount.email,
        adresse: '',
        etablissementOrigine: 'Lycée Excellence & Avenir (Ancien Élève)',
        decisionBulletin,
        moyenneAnnuelle: Math.round(parsedAvg * 100) / 100,
        descriptionVenue: `Réinscription Ancien Élève : ${classeAnterieure} → ${classeVisee} (Moyenne ${parsedAvg.toFixed(2)}/20)`,
        bulletinNomFichier: bulletinFileName || 'bulletin_ancien_eleve.jpg',
        bulletinUrl: bulletinStorageUrl,
        matriculeAttribue: matriculeExistant.trim().toUpperCase() || undefined,
        montantDon: 0,
      });

      void SyncService.synchroniserMaintenant();
      setSubmittedReq(result.request);
      if (!result.synced && result.error) {
        setError(`Dossier enregistré localement, synchronisation en attente : ${result.error}`);
      }
      setNom('');
      setPrenom('');
      setMoyenneAnnuelle('');
      setMatriculeExistant('');
      setBulletinFileName('');
      setBulletinStorageUrl('');
      setPreviewDataUrl('');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 shadow-sm space-y-5">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
              Parcours Ancien Élève · Rentrée {CURRENT_SCHOOL_YEAR}
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1">
              Dépôt du bulletin pour réinscription &amp; validation avant paiement
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Aucun paiement n’est débité maintenant : le Secrétariat vérifie d’abord le bulletin, puis vous recevez une notification pour régler le tarif officiel en ligne.
            </p>
          </div>
        </div>

        {submittedReq && (
          <div className="p-4 sm:p-5 bg-emerald-50 border border-emerald-300 rounded-2xl space-y-3 text-xs text-emerald-950">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold text-sm">
                  Bulletin envoyé au Secrétariat avec succès !
                </p>
                <p className="mt-1">
                  Dossier <strong className="font-mono">{submittedReq.id}</strong> pour{' '}
                  <strong>
                    {submittedReq.prenomEnfant} {submittedReq.nomEnfant}
                  </strong>{' '}
                  ({submittedReq.classeAnterieure} → {submittedReq.classeDemandee}). Statut :{' '}
                  <strong>En attente de vérification</strong> (0 FCFA débité).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onGoToMessages}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Suivre dans Messages</span>
              </button>
              <button
                type="button"
                onClick={() => setSubmittedReq(null)}
                className="px-4 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 font-semibold cursor-pointer"
              >
                Déposer un autre bulletin
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nom de l’élève *
              </label>
              <input
                type="text"
                required
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                placeholder="Ex : OUEDRAOGO"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Prénom(s) de l’élève *
              </label>
              <input
                type="text"
                required
                value={prenom}
                onChange={(e) => setPrenom(e.target.value)}
                placeholder="Ex : Aminata"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Classe antérieure (année écoulée) *
              </label>
              <select
                value={classeAnterieure}
                onChange={(e) => setClasseAnterieure(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {classOptions.map((c) => (
                  <option key={`prev-${c}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nouvelle classe visée *
              </label>
              <select
                value={classeVisee}
                onChange={(e) => setClasseVisee(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {classOptions.map((c) => (
                  <option key={`next-${c}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {targetTarif && (
                <p className="text-[11px] text-emerald-800 font-semibold mt-1">
                  Tarif officiel {targetTarif.niveau} :{' '}
                  <span className="font-mono">
                    {targetTarif.totalExigible.toLocaleString('fr-FR')} FCFA
                  </span>{' '}
                  (à payer uniquement après validation).
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Moyenne annuelle (/20) *
              </label>
              <input
                type="number"
                required
                min={0}
                max={20}
                step="0.01"
                value={moyenneAnnuelle}
                onChange={(e) => setMoyenneAnnuelle(e.target.value)}
                placeholder="Ex : 13.50"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Décision du bulletin *
              </label>
              <select
                value={decisionBulletin}
                onChange={(e) => setDecisionBulletin(e.target.value as AcademicDecision)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="PASSAGE">Passage en classe supérieure</option>
                <option value="REDOUBLEMENT">Redoublement</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Téléphone du parent *
              </label>
              <input
                type="tel"
                required
                value={telephoneParent}
                onChange={(e) => setTelephoneParent(e.target.value)}
                placeholder="Ex : 70 12 34 56"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ancien matricule (facultatif)
              </label>
              <input
                type="text"
                value={matriculeExistant}
                onChange={(e) => setMatriculeExistant(e.target.value.toUpperCase())}
                placeholder="Ex : EDU-26-0042"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {/* Upload Bulletin + Live Preview */}
          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-700">
              Photo ou scan du bulletin de l’année écoulée * (JPG, PNG, WEBP ou PDF — max 4 Mo)
            </label>
            <label
              className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rounded-2xl p-6 cursor-pointer transition-colors ${
                bulletinStorageUrl
                  ? 'border-emerald-400 bg-emerald-50/70'
                  : 'border-slate-300 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/30'
              }`}
            >
              <input
                type="file"
                accept="image/*,.pdf,application/pdf"
                onChange={(e) => void handleBulletinChange(e)}
                className="hidden"
              />
              {isUploading ? (
                <>
                  <RefreshCw className="w-6 h-6 text-emerald-700 animate-spin" />
                  <span className="text-xs font-bold text-emerald-900">
                    Téléversement sécurisé vers Supabase Storage...
                  </span>
                </>
              ) : bulletinStorageUrl ? (
                <>
                  <FileCheck className="w-6 h-6 text-emerald-700" />
                  <span className="text-xs font-bold text-emerald-900">
                    Bulletin téléversé : {bulletinFileName}
                  </span>
                  <span className="text-[11px] text-emerald-700 underline">
                    Cliquez pour remplacer le fichier
                  </span>
                </>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-slate-400" />
                  <span className="text-xs font-semibold text-slate-700">
                    Cliquez ici pour choisir la photo ou le PDF du bulletin
                  </span>
                </>
              )}
            </label>

            {previewDataUrl && !previewIsPdf && (
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Aperçu du bulletin envoyé :</span>
                </div>
                <img
                  src={previewDataUrl}
                  alt="Aperçu du bulletin"
                  className="max-h-72 w-auto mx-auto rounded-lg border border-slate-200 object-contain bg-white"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting || isUploading}
            className="w-full py-3.5 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-400 disabled:cursor-not-allowed text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            {isSubmitting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Envoi au Secrétariat...</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>Soumettre le bulletin au Secrétariat (0 FCFA débité)</span>
              </>
            )}
          </button>
        </form>
      </div>

      {/* Existing returning-student requests for this parent */}
      {returningRequests.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">
            Mes dossiers « Ancien Élève » déposés ({returningRequests.length})
          </h3>
          <div className="divide-y divide-slate-100">
            {returningRequests.map((req) => (
              <div
                key={req.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {req.prenomEnfant} {req.nomEnfant}{' '}
                    <span className="font-mono text-slate-500 font-normal">
                      ({req.classeAnterieure || 'Ancienne classe'} → {req.classeDemandee})
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Moyenne : {req.moyenneAnnuelle ?? '—'}/20 · Bulletin : {req.bulletinNomFichier || 'Joint'}
                    {req.matriculeAttribue ? ` · Matricule : ${req.matriculeAttribue}` : ''}
                  </p>
                  {req.statut === 'refuse' && req.motifRefus && (
                    <p className="text-[11px] text-rose-700 italic mt-1">
                      Motif : « {req.motifRefus} »
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {req.statut === 'en_attente' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                      <Clock className="w-3 h-3" /> En attente de vérification
                    </span>
                  )}
                  {req.statut === 'accepte' && (
                    <button
                      type="button"
                      onClick={() => onGoToPayMatricule(req.matriculeAttribue || `${req.nomEnfant} ${req.prenomEnfant}`)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Validé · Payer maintenant</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {req.statut === 'refuse' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-800 font-bold">
                      <XCircle className="w-3 h-3" /> Refusé
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
