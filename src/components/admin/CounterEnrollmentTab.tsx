import React, { useState } from 'react';
import {
  UserPlus,
  FileText,
  Banknote,
  Printer,
  CheckCircle2,
  AlertCircle,
  HeartHandshake,
  Upload,
  RotateCcw,
  Users,
} from 'lucide-react';
import {
  AcademicDecision,
  AdminTab,
  Payment,
  StaffSession,
  Student,
  TransferReason,
} from '../../types';
import { CURRENT_SCHOOL_YEAR, SchoolStore } from '../../services/store';
import { getStaffSession } from '../../services/supabaseClient';

interface CounterEnrollmentTabProps {
  staffSession?: StaffSession | null;
  onOpenReceipt: (payment: Payment, scolariteTotale?: number, montantPaye?: number) => void;
  onEnrolled: () => void;
  onNavigateToTab: (tab: AdminTab) => void;
}

const CLASSES_LIST = [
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

export const CounterEnrollmentTab: React.FC<CounterEnrollmentTabProps> = ({
  staffSession,
  onOpenReceipt,
  onEnrolled,
  onNavigateToTab,
}) => {
  const resolvedStaff = staffSession ?? getStaffSession();
  const initialTarif = SchoolStore.getTarifForClass('6ème', CURRENT_SCHOOL_YEAR);

  // 1. Bulletin du 3ème trimestre (apporté par le parent)
  const [decisionBulletin, setDecisionBulletin] = useState<AcademicDecision>('PASSAGE');
  const [moyenneAnnuelle, setMoyenneAnnuelle] = useState<string>('12.50');
  const [classePrecedente, setClassePrecedente] = useState<string>('');
  const [etablissementOrigine, setEtablissementOrigine] = useState<string>('');
  const [motifVenue, setMotifVenue] = useState<TransferReason>('DEMENAGEMENT');
  const [descriptionVenue, setDescriptionVenue] = useState<string>('');
  const [bulletinFileName, setBulletinFileName] = useState<string>('');

  // 2. Identité de l'élève & Coordonnées du parent
  const [nom, setNom] = useState<string>('');
  const [prenom, setPrenom] = useState<string>('');
  const [dateNaissance, setDateNaissance] = useState<string>('2014-05-15');
  const [classe, setClasse] = useState<string>('6ème');
  const [scolariteTotale, setScolariteTotale] = useState<number>(
    initialTarif?.totalExigible || 200000
  );
  const [nomParent, setNomParent] = useState<string>('');
  const [telephoneParent, setTelephoneParent] = useState<string>('');
  const [emailParent, setEmailParent] = useState<string>('');
  const [adresse, setAdresse] = useState<string>('Ouagadougou');

  // 3. Paiement en espèces au guichet
  const [montantVerse, setMontantVerse] = useState<number>(50000);
  const [montantDon, setMontantDon] = useState<number>(0);
  const [nomPayeur, setNomPayeur] = useState<string>('');
  const [notesPaiement, setNotesPaiement] = useState<string>(
    'Inscription au guichet avec présentation du bulletin 3ème trimestre'
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [createdRecord, setCreatedRecord] = useState<{
    student: Student;
    payment: Payment | null;
  } | null>(null);

  const handleClassChange = (newClass: string) => {
    setClasse(newClass);
    const tarif = SchoolStore.getTarifForClass(newClass, CURRENT_SCHOOL_YEAR);
    if (tarif) {
      setScolariteTotale(tarif.totalExigible);
      if (montantVerse > tarif.totalExigible) {
        setMontantVerse(tarif.totalExigible);
      }
    }
  };

  const resetForm = () => {
    const defaultTarif = SchoolStore.getTarifForClass('6ème', CURRENT_SCHOOL_YEAR);
    setDecisionBulletin('PASSAGE');
    setMoyenneAnnuelle('12.50');
    setClassePrecedente('');
    setEtablissementOrigine('');
    setMotifVenue('DEMENAGEMENT');
    setDescriptionVenue('');
    setBulletinFileName('');
    setNom('');
    setPrenom('');
    setDateNaissance('2014-05-15');
    setClasse('6ème');
    setScolariteTotale(defaultTarif?.totalExigible || 200000);
    setNomParent('');
    setTelephoneParent('');
    setEmailParent('');
    setAdresse('Ouagadougou');
    setMontantVerse(50000);
    setMontantDon(0);
    setNomPayeur('');
    setNotesPaiement('Inscription au guichet avec présentation du bulletin 3ème trimestre');
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!nom.trim() || !prenom.trim()) {
      setErrorMsg('Veuillez saisir le nom et le prénom de l’élève lus sur le bulletin.');
      return;
    }
    if (!nomParent.trim() || !telephoneParent.trim()) {
      setErrorMsg('Veuillez saisir le nom complet et le numéro de téléphone du parent.');
      return;
    }

    const parsedMoy = moyenneAnnuelle.trim() ? Number(moyenneAnnuelle.replace(',', '.')) : undefined;
    if (parsedMoy !== undefined && (Number.isNaN(parsedMoy) || parsedMoy < 0 || parsedMoy > 20)) {
      setErrorMsg('La moyenne du 3ème trimestre doit être comprise entre 0 et 20.');
      return;
    }

    const cashScolarite = Math.max(0, Number(montantVerse) || 0);
    const cashDon = Math.max(0, Number(montantDon) || 0);

    if (cashScolarite > scolariteTotale) {
      setErrorMsg('Le versement sur la scolarité ne peut pas dépasser la scolarité totale exigible.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { student, payment } = await SchoolStore.enrollStudentWithPaymentAsync(
        {
          nom: nom.trim().toUpperCase(),
          prenom: prenom.trim(),
          dateNaissance,
          classe,
          anneeScolaire: CURRENT_SCHOOL_YEAR,
          scolariteTotale: Number(scolariteTotale),
          nomParent: nomParent.trim(),
          telephoneParent: telephoneParent.trim(),
          emailParent: emailParent.trim() || undefined,
          adresse: adresse.trim() || 'Ouagadougou',
          classePrecedente: classePrecedente.trim() || undefined,
          etablissementOrigine: etablissementOrigine.trim() || undefined,
          decisionBulletin,
          moyenneAnnuelle: parsedMoy,
          motifVenue,
          descriptionVenue: descriptionVenue.trim() || undefined,
          bulletinNomFichier: bulletinFileName || undefined,
          montantDonTotal: cashDon,
          statutReinscription: 'REINSCRIT',
        },
        cashScolarite > 0 || cashDon > 0
          ? {
              montantScolarite: cashScolarite,
              montantDon: cashDon,
              nomPayeur: nomPayeur.trim() || nomParent.trim(),
              telephonePayeur: telephoneParent.trim(),
              agentNom: resolvedStaff?.author || 'Secrétaire Principale',
              notes: notesPaiement.trim() || undefined,
            }
          : undefined
      );

      setCreatedRecord({ student, payment });
      onEnrolled();
      resetForm();

      if (payment) {
        onOpenReceipt(payment, student.scolariteTotale, student.montantPaye);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalEncaisse = (Number(montantVerse) || 0) + (Number(montantDon) || 0);
  const resteApresVersement = Math.max(0, scolariteTotale - (Number(montantVerse) || 0));

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <span>Guichet Secrétariat</span>
            <span aria-hidden="true">·</span>
            <span>Inscription en présentiel</span>
            <span aria-hidden="true">·</span>
            <span>Session {CURRENT_SCHOOL_YEAR}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>Inscrire un Élève au Guichet (Bulletin + Paiement Espèces)</span>
          </h2>
        </div>

        <button
          type="button"
          onClick={() => onNavigateToTab('eleves')}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Users className="w-4 h-4 text-slate-600" />
          <span>Voir tous les élèves</span>
        </button>
      </div>

      {/* Confirmation Banner */}
      {createdRecord && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-emerald-950 text-sm">
                Élève inscrit avec succès : {createdRecord.student.prenom} {createdRecord.student.nom} ({createdRecord.student.matricule} · {createdRecord.student.classe})
              </p>
              <p className="text-emerald-800 mt-0.5">
                {createdRecord.payment
                  ? `Paiement espèces de ${createdRecord.payment.montant.toLocaleString('fr-FR')} FCFA enregistré (Quittance ${createdRecord.payment.reference}).`
                  : 'Élève enregistré sans versement immédiat. Vous pourrez encaisser la scolarité plus tard au Guichet Espèces.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {createdRecord.payment ? (
              <button
                type="button"
                onClick={() =>
                  onOpenReceipt(
                    createdRecord.payment!,
                    createdRecord.student.scolariteTotale,
                    createdRecord.student.montantPaye
                  )
                }
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Réimprimer le Reçu</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateToTab('guichet')}
                className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Banknote className="w-4 h-4" />
                <span>Aller au Guichet Espèces</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main 3-Step Form */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (7 cols): Bulletin + Identité élève & parent */}
        <div className="lg:col-span-7 space-y-5">
          {/* Card 1: Vérification du Bulletin du 3ème Trimestre */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-700" />
                <span>1. Informations relevées sur le bulletin du 3ème trimestre</span>
              </h3>
              <span className="text-[11px] text-slate-500">Document apporté par le parent</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Décision du conseil de classe (3ème Trimestre) *
                </label>
                <select
                  value={decisionBulletin}
                  onChange={(e) => setDecisionBulletin(e.target.value as AcademicDecision)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 font-semibold text-slate-800"
                >
                  <option value="PASSAGE">Admis(e) — Passe en classe supérieure</option>
                  <option value="REDOUBLEMENT">Ajourné(e) — Redoublement de classe</option>
                  <option value="NOUVEAU_CYCLE">Nouveau cycle / Entrée directe (6ème...)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Moyenne générale (/20)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="20"
                  value={moyenneAnnuelle}
                  onChange={(e) => setMoyenneAnnuelle(e.target.value)}
                  placeholder="Ex: 12.75"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Classe fréquentée l&apos;an passé
                </label>
                <input
                  type="text"
                  value={classePrecedente}
                  onChange={(e) => setClassePrecedente(e.target.value)}
                  placeholder="Ex: CM2 ou 6ème"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Établissement d&apos;origine (si transfert / nouveau)
                </label>
                <input
                  type="text"
                  value={etablissementOrigine}
                  onChange={(e) => setEtablissementOrigine(e.target.value)}
                  placeholder="Ex: Collège Saint-Exupéry / École Publique Secteur 28"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Motif de venue</label>
                <select
                  value={motifVenue}
                  onChange={(e) => setMotifVenue(e.target.value as TransferReason)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="DEMENAGEMENT">Déménagement / Mutation famille</option>
                  <option value="RAPPROCHEMENT">Rapprochement domicile</option>
                  <option value="EXCELLENCE">Recherche d&apos;excellence</option>
                  <option value="EXCLUSION_PROBLEME">Changement suite difficulté scolaire</option>
                  <option value="AUTRE">Première inscription / Autre motif</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Référence scan bulletin (facultatif)
                </label>
                <label className="w-full px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center gap-2 cursor-pointer truncate">
                  <Upload className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span className="truncate">
                    {bulletinFileName || 'Joindre le fichier du bulletin (optionnel)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setBulletinFileName(f.name);
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-semibold text-slate-700 mb-1">
                Appréciation ou remarque du bulletin (facultatif)
              </label>
              <input
                type="text"
                value={descriptionVenue}
                onChange={(e) => setDescriptionVenue(e.target.value)}
                placeholder="Ex: Bon comportement, encouragements, dossier complet vérifié au guichet"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </section>

          {/* Card 2: Identité Élève & Coordonnées Parent */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                2. Identité de l&apos;élève &amp; Coordonnées du parent
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nom de famille *</label>
                <input
                  type="text"
                  required
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  placeholder="Ex: KABORÉ"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Prénom(s) *</label>
                <input
                  type="text"
                  required
                  value={prenom}
                  onChange={(e) => setPrenom(e.target.value)}
                  placeholder="Ex: Wendyam"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date de naissance *</label>
                <input
                  type="date"
                  required
                  value={dateNaissance}
                  onChange={(e) => setDateNaissance(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Classe d&apos;inscription ({CURRENT_SCHOOL_YEAR}) *
                </label>
                <select
                  value={classe}
                  onChange={(e) => handleClassChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {CLASSES_LIST.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Scolarité totale exigible (FCFA) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="5000"
                  value={scolariteTotale}
                  onChange={(e) => setScolariteTotale(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nom complet du Parent / Tuteur *
                </label>
                <input
                  type="text"
                  required
                  value={nomParent}
                  onChange={(e) => setNomParent(e.target.value)}
                  placeholder="Ex: M. Souleymane Kaboré"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Téléphone du Parent *
                </label>
                <input
                  type="tel"
                  required
                  value={telephoneParent}
                  onChange={(e) => setTelephoneParent(e.target.value)}
                  placeholder="Ex: 70 12 34 56"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Quartier / Adresse
                </label>
                <input
                  type="text"
                  value={adresse}
                  onChange={(e) => setAdresse(e.target.value)}
                  placeholder="Ex: Secteur 28, Ouagadougou"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Email du Parent (facultatif)
                </label>
                <input
                  type="email"
                  value={emailParent}
                  onChange={(e) => setEmailParent(e.target.value)}
                  placeholder="Ex: parent@email.bf"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right Column (5 cols): Cash Payment & Receipt Generation */}
        <div className="lg:col-span-5 space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Banknote className="w-4 h-4 text-emerald-700" />
                <span>3. Encaissement espèces &amp; Reçu</span>
              </h3>
              <span className="text-xs font-mono tabular-nums font-bold text-slate-600">
                Tarif {classe} : {scolariteTotale.toLocaleString('fr-FR')} F
              </span>
            </div>

            <div className="text-xs space-y-2">
              <label className="block font-semibold text-slate-700">
                Somme versée sur la scolarité (FCFA)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: '0 F (Sans paiement)', value: 0 },
                  { label: '25 000 F', value: 25000 },
                  { label: '50 000 F', value: 50000 },
                  { label: '100 000 F', value: 100000 },
                  { label: `Solder (${scolariteTotale.toLocaleString('fr-FR')} F)`, value: scolariteTotale },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setMontantVerse(preset.value)}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                      montantVerse === preset.value
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <input
                type="number"
                min="0"
                max={scolariteTotale}
                step="500"
                value={montantVerse}
                onChange={(e) => setMontantVerse(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono tabular-nums font-bold text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="p-3.5 bg-purple-50/60 border border-purple-200 rounded-xl space-y-2 text-xs">
              <label className="font-semibold text-purple-950 flex items-center gap-1.5">
                <HeartHandshake className="w-4 h-4 text-purple-700" />
                <span>Don / Soutien volontaire (FCFA — facultatif)</span>
              </label>
              <input
                type="number"
                min="0"
                step="500"
                value={montantDon}
                onChange={(e) => setMontantDon(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-lg border border-purple-200 bg-white font-mono tabular-nums font-bold text-purple-950 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nom du déposant (si différent du parent)
                </label>
                <input
                  type="text"
                  value={nomPayeur}
                  onChange={(e) => setNomPayeur(e.target.value)}
                  placeholder={nomParent || 'Par défaut : nom du parent'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Observation imprimée sur le reçu
                </label>
                <input
                  type="text"
                  value={notesPaiement}
                  onChange={(e) => setNotesPaiement(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* Summary box */}
            <div className="p-4 rounded-xl bg-slate-900 text-white space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-300">
                <span>Total espèces reçu au guichet :</span>
                <span className="font-mono tabular-nums font-extrabold text-base text-emerald-400">
                  {totalEncaisse.toLocaleString('fr-FR')} FCFA
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <span>Reste à payer après ce reçu :</span>
                <span className="font-mono tabular-nums font-semibold text-white">
                  {resteApresVersement.toLocaleString('fr-FR')} FCFA
                </span>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch gap-2.5 pt-1">
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white font-bold text-xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {totalEncaisse > 0 ? (
                  <Printer className="w-4 h-4 shrink-0" />
                ) : (
                  <UserPlus className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {isSubmitting
                    ? 'Enregistrement en cours...'
                    : totalEncaisse > 0
                    ? `Inscrire l'Élève, Encaisser ${totalEncaisse.toLocaleString('fr-FR')} F & Générer le Reçu`
                    : "Inscrire l'Élève (sans paiement)"}
                </span>
              </button>

              <button
                type="button"
                onClick={resetForm}
                className="py-3 px-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                title="Réinitialiser le formulaire"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Effacer</span>
              </button>
            </div>
          </section>
        </div>
      </form>
    </div>
  );
};
