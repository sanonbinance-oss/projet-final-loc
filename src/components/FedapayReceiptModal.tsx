import React, { useEffect, useState } from 'react';
import { Printer, Download, CheckCircle2, X, ShieldCheck } from 'lucide-react';
import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import type { EleveRecord, PaiementRecord } from '../lib/supabase';
import { DEFAULT_SCHOOL_INFO, CURRENT_SCHOOL_YEAR } from '../services/store';

interface FedapayReceiptModalProps {
  eleve: EleveRecord | null;
  paiement: PaiementRecord | null;
  onClose: () => void;
}

function formatFcfa(value: number): string {
  return `${Math.round(Number(value) || 0)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
}

export const FedapayReceiptModal: React.FC<FedapayReceiptModalProps> = ({
  eleve,
  paiement,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const reference = paiement?.reference_fedapay || '';
  const verifyPayload =
    reference && eleve
      ? `EDUPAY|FEDAPAY:${reference}|MAT:${eleve.matricule}|MONTANT:${paiement?.montant || 0}`
      : '';

  useEffect(() => {
    if (!verifyPayload) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(verifyPayload, {
      width: 140,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [verifyPayload]);

  if (!eleve || !paiement) return null;

  const school = DEFAULT_SCHOOL_INFO;
  const dateFormatted = new Date(paiement.created_at).toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const resteAPayer = Math.max(0, eleve.scolarite_totale - eleve.montant_deja_paye);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();

    // Header banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 34, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(school.nom, 15, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`${school.adresse} · ${school.ville} · Tél: ${school.telephone}`, 15, 21);
    doc.text(`Année scolaire : ${CURRENT_SCHOOL_YEAR} · Reçu officiel de paiement`, 15, 27);

    // Title block
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('REÇU DE RÈGLEMENT DE SCOLARITÉ (FEDAPAY)', 15, 48);

    doc.setFontSize(10);
    doc.setTextColor(5, 150, 105);
    doc.text(`Réf. FedaPay : ${paiement.reference_fedapay}`, 15, 55);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.text(`Date : ${dateFormatted}`, pageW - 15, 55, { align: 'right' });

    // Separator
    doc.setDrawColor(203, 213, 225);
    doc.line(15, 60, pageW - 15, 60);

    // Student info
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(15, 66, pageW - 30, 34, 3, 3, 'F');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('Informations de l’élève', 20, 74);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text(`Nom complet : ${eleve.nom_complet}`, 20, 82);
    doc.text(`Matricule : ${eleve.matricule}`, 120, 82);
    doc.text(`Classe : ${eleve.classe}`, 20, 90);
    doc.text(`Téléphone parent : ${eleve.telephone_parent || '-'}`, 120, 90);

    // Payment details table
    let y = 112;
    doc.setFillColor(241, 245, 249);
    doc.rect(15, y, pageW - 30, 9, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Désignation', 20, y + 6);
    doc.text('Montant', pageW - 20, y + 6, { align: 'right' });

    const rows: Array<[string, string, boolean]> = [
      ['Scolarité annuelle totale', formatFcfa(eleve.scolarite_totale), false],
      ['Versement effectué ce jour (FedaPay)', formatFcfa(paiement.montant), true],
      ['Total cumulé déjà payé', formatFcfa(eleve.montant_deja_paye), false],
      [
        'Reste à payer sur la scolarité',
        resteAPayer === 0 ? '0 FCFA (SOLDÉ)' : formatFcfa(resteAPayer),
        true,
      ],
    ];

    y += 9;
    rows.forEach(([label, val, bold], idx) => {
      doc.setDrawColor(226, 232, 240);
      if (idx === 1) {
        doc.setFillColor(236, 253, 245);
        doc.rect(15, y, pageW - 30, 11, 'F');
      } else {
        doc.rect(15, y, pageW - 30, 11, 'S');
      }
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setTextColor(idx === 1 ? 6 : 15, idx === 1 ? 95 : 23, idx === 1 ? 70 : 42);
      doc.text(label, 20, y + 7);
      doc.text(val, pageW - 20, y + 7, { align: 'right' });
      y += 11;
    });

    // Status + QR code
    y += 12;
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.6);
    doc.roundedRect(15, y, 75, 22, 2, 2, 'S');
    doc.setTextColor(5, 150, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`STATUT : ${paiement.statut.toUpperCase()}`, 21, y + 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Paiement certifié via FedaPay Checkout', 21, y + 16);

    if (qrDataUrl) {
      doc.addImage(qrDataUrl, 'PNG', pageW - 43, y - 2, 28, 28);
      doc.setFontSize(7.5);
      doc.text(`Réf: ${paiement.reference_fedapay}`, pageW - 29, y + 30, { align: 'center' });
    }

    // Footer
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Quittance générée électroniquement le ${new Date().toLocaleDateString('fr-FR')} — ${school.nom}.`,
      pageW / 2,
      278,
      { align: 'center' }
    );

    const safeMatricule = eleve.matricule.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeRef = paiement.reference_fedapay.replace(/[^a-zA-Z0-9_-]/g, '_');
    doc.save(`recu_scolarite_${safeMatricule}_${safeRef}.pdf`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-6">
        {/* Control Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-5 py-4 bg-slate-900 text-white border-b border-slate-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="font-semibold text-sm">Reçu de Paiement FedaPay</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Télécharger PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimer</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Area */}
        <div className="printable-receipt p-6 sm:p-8 bg-white text-slate-900 space-y-6">
          <div className="border-b-2 border-slate-900 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div>
              <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
                {school.ville}, {school.pays}
              </span>
              <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
                {school.nom}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {school.adresse} · Tél : {school.telephone}
              </p>
            </div>
            <div className="sm:text-right shrink-0">
              <span className="inline-block border border-slate-900 rounded-lg px-3 py-1.5 bg-slate-50 font-mono text-xs font-bold">
                Année {CURRENT_SCHOOL_YEAR}
              </span>
              <div className="mt-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5" /> Paiement certifié ({paiement.statut})
                </span>
              </div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                Quittance Officielle
              </span>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                RÈGLEMENT DE SCOLARITÉ — FEDAPAY
              </h2>
            </div>
            <div className="sm:text-right">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                Référence FedaPay
              </span>
              <span className="font-mono text-sm font-extrabold text-emerald-700">
                {paiement.reference_fedapay}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <span className="font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-200 pb-1">
                Élève
              </span>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Nom complet :</span>
                <span className="font-bold text-slate-900 text-right">{eleve.nom_complet}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Matricule :</span>
                <span className="font-mono font-bold text-slate-900">{eleve.matricule}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Classe :</span>
                <span className="font-bold text-emerald-800">{eleve.classe}</span>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <span className="font-bold text-slate-500 uppercase tracking-wider block border-b border-slate-200 pb-1">
                Transaction
              </span>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Date :</span>
                <span className="font-mono text-slate-800 text-right">{dateFormatted}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Téléphone parent :</span>
                <span className="font-mono font-semibold text-slate-800">
                  {eleve.telephone_parent || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Canal :</span>
                <span className="font-semibold text-slate-800">FedaPay Checkout (XOF)</span>
              </div>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className="bg-slate-100 text-slate-700 text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Désignation</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="py-3 px-4 text-slate-700">Scolarité annuelle totale</td>
                  <td className="py-3 px-4 text-right font-mono font-medium">
                    {formatFcfa(eleve.scolarite_totale)}
                  </td>
                </tr>
                <tr className="bg-emerald-50">
                  <td className="py-3 px-4 font-bold text-emerald-950">
                    Montant payé sur ce reçu
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-extrabold text-emerald-800 text-base">
                    {formatFcfa(paiement.montant)}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 text-slate-700">Total cumulé déjà payé</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold">
                    {formatFcfa(eleve.montant_deja_paye)}
                  </td>
                </tr>
                <tr className="bg-slate-50 font-bold">
                  <td className="py-3 px-4 text-slate-900">Reste à payer</td>
                  <td
                    className={`py-3 px-4 text-right font-mono ${
                      resteAPayer === 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {resteAPayer === 0 ? '0 FCFA (SOLDÉ)' : formatFcfa(resteAPayer)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-3 border-t border-slate-200">
            <div className="text-xs text-slate-500 space-y-1">
              <p className="font-semibold text-slate-700">
                Quittance électronique officielle
              </p>
              <p>
                Conservez ce document comme preuve de versement auprès de l’établissement.
              </p>
            </div>
            {qrDataUrl && (
              <div className="flex flex-col items-center shrink-0">
                <img
                  src={qrDataUrl}
                  alt={`QR Code ${paiement.reference_fedapay}`}
                  className="w-20 h-20 border border-slate-200 rounded-lg p-1 bg-white"
                />
                <span className="text-[10px] font-mono text-slate-500 mt-1">
                  {paiement.reference_fedapay}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
