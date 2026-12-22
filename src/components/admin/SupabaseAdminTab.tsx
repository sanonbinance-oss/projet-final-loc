import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  UserPlus,
  UploadCloud,
  Download,
  RefreshCw,
  Trash2,
  Printer,
  Search,
  AlertCircle,
  CheckCircle2,
  Receipt,
  GraduationCap,
} from 'lucide-react';
import {
  type EleveRecord,
  type PaiementWithEleveRecord,
  type NewEleveInput,
  isSupabaseConfigured,
  listAllEleves,
  createEleve,
  importElevesBatch,
  removeEleveById,
  listAllPaiementsWithEleve,
} from '../../lib/supabase';
import { isFedapayConfigured } from '../../lib/fedapay';
import { FedapayReceiptModal } from '../FedapayReceiptModal';

function formatFcfa(value: number): string {
  return `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} FCFA`;
}

export const SupabaseAdminTab: React.FC = () => {
  const [eleves, setEleves] = useState<EleveRecord[]>([]);
  const [paiements, setPaiements] = useState<PaiementWithEleveRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Add student form
  const [matricule, setMatricule] = useState('');
  const [nomComplet, setNomComplet] = useState('');
  const [classe, setClasse] = useState('6ème');
  const [scolariteTotale, setScolariteTotale] = useState('200000');
  const [montantDejaPaye, setMontantDejaPaye] = useState('0');
  const [telephoneParent, setTelephoneParent] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // CSV Import
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isImporting, setIsImporting] = useState(false);

  // Receipt modal
  const [activeReceipt, setActiveReceipt] = useState<{
    eleve: EleveRecord;
    paiement: PaiementWithEleveRecord;
  } | null>(null);

  const loadData = async () => {
    if (!isSupabaseConfigured) return;
    setIsLoading(true);
    const [elevesRes, paiementsRes] = await Promise.all([
      listAllEleves(),
      listAllPaiementsWithEleve(),
    ]);
    setIsLoading(false);
    if (elevesRes.error) {
      setFeedback({ type: 'err', text: elevesRes.error });
    } else {
      setEleves(elevesRes.data);
    }
    if (!paiementsRes.error) {
      setPaiements(paiementsRes.data);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleAddEleve = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!matricule.trim() || !nomComplet.trim() || !classe.trim() || !telephoneParent.trim()) {
      setFeedback({ type: 'err', text: 'Veuillez remplir tous les champs obligatoires.' });
      return;
    }

    setIsSaving(true);
    const res = await createEleve({
      matricule,
      nom_complet: nomComplet,
      classe,
      scolarite_totale: Number(scolariteTotale) || 0,
      montant_deja_paye: Number(montantDejaPaye) || 0,
      telephone_parent: telephoneParent,
    });
    setIsSaving(false);

    if (res.error || !res.data) {
      setFeedback({ type: 'err', text: res.error || 'Impossible d’ajouter l’élève.' });
      return;
    }

    setMatricule('');
    setNomComplet('');
    setMontantDejaPaye('0');
    setTelephoneParent('');
    setFeedback({ type: 'ok', text: `Élève ${res.data.nom_complet} (${res.data.matricule}) ajouté dans Supabase.` });
    await loadData();
  };

  const handleDownloadCsvTemplate = () => {
    const content = [
      'matricule;nom_complet;classe;scolarite_totale;montant_deja_paye;telephone_parent',
      'EDU-27-0001;OUEDRAOGO Abdoul Kader;6ème;200000;50000;70123456',
      'EDU-27-0002;KABORE Fatimata;3ème;240000;0;78445566',
      'EDU-27-0003;TRAORE Amadou;Tle D;325000;150000;76998877',
    ].join('\n');
    const blob = new Blob([new Uint8Array([0xef, 0xbb, 0xbf]), content], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'modele_eleves_supabase.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setIsImporting(true);

    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
      if (lines.length < 2) {
        setFeedback({ type: 'err', text: 'Le fichier CSV doit contenir une ligne d’en-tête et au moins un élève.' });
        return;
      }

      const delim = lines[0].includes(';') ? ';' : ',';
      const headers = lines[0].toLowerCase().split(delim).map((h) => h.trim().replace(/^["']|["']$/g, ''));

      const idxMat = headers.findIndex((h) => h.includes('matricule'));
      const idxNom = headers.findIndex((h) => h.includes('nom_complet') || h === 'nom');
      const idxPrenom = headers.findIndex((h) => h.includes('prenom'));
      const idxClasse = headers.findIndex((h) => h.includes('classe'));
      const idxTot = headers.findIndex((h) => h.includes('scolarite'));
      const idxPaye = headers.findIndex((h) => h.includes('paye'));
      const idxTel = headers.findIndex((h) => h.includes('tel'));

      const rows: NewEleveInput[] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(delim).map((c) => c.trim().replace(/^["']|["']$/g, ''));
        const mat = idxMat >= 0 ? cols[idxMat] : cols[0];
        const rawNom = idxNom >= 0 ? cols[idxNom] : cols[1];
        const rawPrenom = idxPrenom >= 0 ? cols[idxPrenom] : '';
        const nom = rawPrenom ? `${rawNom} ${rawPrenom}`.trim() : rawNom;
        const cls = idxClasse >= 0 ? cols[idxClasse] : cols[2] || '6ème';
        const tot = idxTot >= 0 ? Number(cols[idxTot]) : Number(cols[3]) || 200000;
        const paye = idxPaye >= 0 ? Number(cols[idxPaye]) : Number(cols[4]) || 0;
        const tel = idxTel >= 0 ? cols[idxTel] : cols[5] || '';

        if (mat && nom) {
          rows.push({
            matricule: mat,
            nom_complet: nom,
            classe: cls,
            scolarite_totale: Number.isFinite(tot) ? tot : 200000,
            montant_deja_paye: Number.isFinite(paye) ? paye : 0,
            telephone_parent: tel,
          });
        }
      }

      const res = await importElevesBatch(rows);
      if (res.ok) {
        setFeedback({ type: 'ok', text: `${res.count} élève(s) importé(s) ou mis à jour dans Supabase.` });
        await loadData();
      } else {
        setFeedback({ type: 'err', text: res.error || 'Échec de l’importation.' });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lecture du fichier CSV.',
      });
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteEleve = async (eleve: EleveRecord) => {
    setFeedback(null);
    const res = await removeEleveById(eleve.id);
    if (res.ok) {
      setFeedback({ type: 'ok', text: `Élève ${eleve.nom_complet} supprimé.` });
      await loadData();
    } else {
      setFeedback({ type: 'err', text: res.error || 'Impossible de supprimer cet élève.' });
    }
  };

  const filteredEleves = eleves.filter((e) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      e.matricule.toLowerCase().includes(q) ||
      e.nom_complet.toLowerCase().includes(q) ||
      e.classe.toLowerCase().includes(q)
    );
  });

  const totalEncaisse = paiements
    .filter((p) => String(p.statut || '').toLowerCase() === 'approved')
    .reduce((sum, p) => sum + (Number(p.montant) || 0), 0);

  return (
    <div className="space-y-6">
      {/* Status Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Base Supabase &amp; Paiements FedaPay
            </h2>
            <p className="text-xs text-slate-500">
              Tables <code className="font-mono font-semibold">eleves</code> ({eleves.length}) ·{' '}
              <code className="font-mono font-semibold">paiements</code> ({paiements.length}) · Encaissé :{' '}
              <strong className="text-emerald-700 font-mono">{formatFcfa(totalEncaisse)}</strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-2.5 py-1 rounded text-[11px] font-bold border ${
              isSupabaseConfigured
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            Supabase : {isSupabaseConfigured ? 'Configuré' : 'Clés manquantes'}
          </span>
          <span
            className={`px-2.5 py-1 rounded text-[11px] font-bold border ${
              isFedapayConfigured
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            FedaPay : {isFedapayConfigured ? 'Configuré' : 'Clé manquante'}
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={isLoading || !isSupabaseConfigured}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Add Student + CSV Import */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleAddEleve}
          className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <UserPlus className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Ajouter un élève dans Supabase
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Matricule *</label>
              <input
                type="text"
                required
                value={matricule}
                onChange={(e) => setMatricule(e.target.value)}
                placeholder="EDU-27-0004"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Nom complet *</label>
              <input
                type="text"
                required
                value={nomComplet}
                onChange={(e) => setNomComplet(e.target.value)}
                placeholder="Ex : SANON Awa"
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Classe *</label>
              <input
                type="text"
                required
                value={classe}
                onChange={(e) => setClasse(e.target.value)}
                placeholder="6ème"
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Scolarité totale (FCFA) *</label>
              <input
                type="number"
                required
                min={0}
                value={scolariteTotale}
                onChange={(e) => setScolariteTotale(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Déjà payé (FCFA)</label>
              <input
                type="number"
                min={0}
                value={montantDejaPaye}
                onChange={(e) => setMontantDejaPaye(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Téléphone parent *</label>
              <input
                type="tel"
                required
                value={telephoneParent}
                onChange={(e) => setTelephoneParent(e.target.value)}
                placeholder="70123456"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={isSaving || !isSupabaseConfigured}
                className="w-full py-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold cursor-pointer"
              >
                {isSaving ? 'Ajout...' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </form>

        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <UploadCloud className="w-4 h-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-slate-900">Importer une liste CSV</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Importez plusieurs élèves en une seule fois dans la table{' '}
              <code className="font-mono font-semibold">eleves</code> (les matricules existants sont mis à jour).
            </p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleDownloadCsvTemplate}
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Télécharger le modèle CSV</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={(e) => void handleImportCsv(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting || !isSupabaseConfigured}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>{isImporting ? 'Import en cours...' : 'Choisir un fichier CSV'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Élèves enregistrés ({filteredEleves.length})
            </h3>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtrer par matricule, nom, classe..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[11px]">
              <tr>
                <th className="py-2.5 px-3">Matricule</th>
                <th className="py-2.5 px-3">Nom complet</th>
                <th className="py-2.5 px-3">Classe</th>
                <th className="py-2.5 px-3">Téléphone parent</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3 text-right">Déjà payé</th>
                <th className="py-2.5 px-3 text-right">Reste</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEleves.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    Aucun élève chargé.
                  </td>
                </tr>
              ) : (
                filteredEleves.map((el) => {
                  const reste = Math.max(0, el.scolarite_totale - el.montant_deja_paye);
                  return (
                    <tr key={el.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{el.matricule}</td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">{el.nom_complet}</td>
                      <td className="py-2.5 px-3">{el.classe}</td>
                      <td className="py-2.5 px-3 font-mono">{el.telephone_parent}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{formatFcfa(el.scolarite_totale)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-semibold">
                        {formatFcfa(el.montant_deja_paye)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800">
                        {formatFcfa(reste)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteEleve(el)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Supprimer cet élève"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* All Payments Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <Receipt className="w-4 h-4 text-emerald-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Tous les paiements FedaPay enregistrés ({paiements.length})
          </h3>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[11px]">
              <tr>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Référence FedaPay</th>
                <th className="py-2.5 px-3">Élève</th>
                <th className="py-2.5 px-3">Classe</th>
                <th className="py-2.5 px-3">Statut</th>
                <th className="py-2.5 px-3 text-right">Montant</th>
                <th className="py-2.5 px-3 text-right">Reçu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paiements.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    Aucun paiement enregistré pour le moment.
                  </td>
                </tr>
              ) : (
                paiements.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                      {new Date(p.created_at).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                      {p.reference_fedapay}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-slate-900 block">
                        {p.eleves?.nom_complet || '-'}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {p.eleves?.matricule || ''}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">{p.eleves?.classe || '-'}</td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] uppercase">
                        {p.statut}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-800 whitespace-nowrap">
                      {formatFcfa(p.montant)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {p.eleves && (
                        <button
                          type="button"
                          onClick={() =>
                            setActiveReceipt({
                              eleve: {
                                id: p.eleve_id,
                                matricule: p.eleves!.matricule,
                                nom_complet: p.eleves!.nom_complet,
                                classe: p.eleves!.classe,
                                telephone_parent: p.eleves!.telephone_parent,
                                scolarite_totale: p.eleves!.scolarite_totale,
                                montant_deja_paye: p.eleves!.montant_deja_paye,
                              },
                              paiement: p,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <FedapayReceiptModal
        eleve={activeReceipt?.eleve || null}
        paiement={activeReceipt?.paiement || null}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
};
