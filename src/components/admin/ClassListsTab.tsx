import React, { useMemo, useState } from 'react';
import {
  ClipboardList,
  Download,
  FileSpreadsheet,
  Printer,
  Search,
  Users,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { StaffSession, Student } from '../../types';
import {
  CURRENT_SCHOOL_YEAR,
  DEFAULT_SCHOOL_INFO,
  SchoolStore,
} from '../../services/store';
import { getStaffSession } from '../../services/supabaseClient';

interface ClassListsTabProps {
  students: Student[];
  staffSession?: StaffSession | null;
}

type RosterScope = 'CONFIRMED' | 'ALL_CURRENT_YEAR' | 'ALL';
type SortMode = 'NAME' | 'MATRICULE';

const CANONICAL_CLASSES = [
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

function normalizePdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u00A0/g, ' ');
}

function sanitizeFileSegment(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function formatBirthDate(value?: string): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export const ClassListsTab: React.FC<ClassListsTabProps> = ({
  students,
  staffSession,
}) => {
  const school = DEFAULT_SCHOOL_INFO;
  const resolvedStaff = staffSession ?? getStaffSession();

  const [selectedClass, setSelectedClass] = useState<string>(() => {
    const active = students.filter(
      (s) =>
        s.statut !== 'radie' &&
        (s.anneeScolaire || CURRENT_SCHOOL_YEAR) === CURRENT_SCHOOL_YEAR &&
        s.statutReinscription !== 'EN_ATTENTE_REINSCRIPTION'
    );
    const has6eme = active.some((s) => s.classe === '6ème');
    if (has6eme || active.length === 0) return '6ème';
    return active[0].classe || 'ALL_CLASSES';
  });
  const [scope, setScope] = useState<RosterScope>('CONFIRMED');
  const [sortBy, setSortBy] = useState<SortMode>('NAME');
  const [search, setSearch] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [roomName, setRoomName] = useState('');
  const [includeBirthDate, setIncludeBirthDate] = useState(true);
  const [includeParentContact, setIncludeParentContact] = useState(false);
  const [includeTeacherColumns, setIncludeTeacherColumns] = useState(true);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const notifyAction = (message: string) => {
    setExportFeedback(message);
    window.setTimeout(() => {
      setExportFeedback((prev) => (prev === message ? null : prev));
    }, 4500);
  };

  // Students eligible under selected enrollment scope (excluding radie)
  const scopedStudents = useMemo(() => {
    return students.filter((s) => {
      if (s.statut === 'radie') return false;
      const year = s.anneeScolaire || CURRENT_SCHOOL_YEAR;
      if (scope === 'CONFIRMED') {
        return year === CURRENT_SCHOOL_YEAR && s.statutReinscription !== 'EN_ATTENTE_REINSCRIPTION';
      }
      if (scope === 'ALL_CURRENT_YEAR') {
        return year === CURRENT_SCHOOL_YEAR;
      }
      return true;
    });
  }, [students, scope]);

  // All class labels: canonical classes + any additional classes found in students
  const allClassNames = useMemo(() => {
    const extras = new Set<string>();
    for (const s of scopedStudents) {
      const c = (s.classe || '').trim();
      if (c && !CANONICAL_CLASSES.includes(c)) {
        extras.add(c);
      }
    }
    return [
      ...CANONICAL_CLASSES,
      ...Array.from(extras).sort((a, b) => a.localeCompare(b, 'fr')),
    ];
  }, [scopedStudents]);

  // Pre-compute sorted student lists per class
  const studentsByClass = useMemo(() => {
    const map = new Map<string, Student[]>();
    for (const c of allClassNames) {
      map.set(c, []);
    }
    for (const s of scopedStudents) {
      const c = (s.classe || '').trim() || 'Non classé';
      if (!map.has(c)) map.set(c, []);
      map.get(c)!.push(s);
    }
    for (const [key, list] of map.entries()) {
      list.sort((a, b) => {
        if (sortBy === 'MATRICULE') {
          return a.matricule.localeCompare(b.matricule, 'fr');
        }
        const byLast = a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' });
        if (byLast !== 0) return byLast;
        return a.prenom.localeCompare(b.prenom, 'fr', { sensitivity: 'base' });
      });
      map.set(key, list);
    }
    return map;
  }, [allClassNames, scopedStudents, sortBy]);

  // Active sections to display / export / print
  const activeRosters = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filterList = (list: Student[]) => {
      if (!q) return list;
      return list.filter(
        (s) =>
          s.nom.toLowerCase().includes(q) ||
          s.prenom.toLowerCase().includes(q) ||
          s.matricule.toLowerCase().includes(q) ||
          (s.nomParent && s.nomParent.toLowerCase().includes(q))
      );
    };

    if (selectedClass === 'ALL_CLASSES') {
      return allClassNames
        .map((c) => ({
          classe: c,
          students: filterList(studentsByClass.get(c) || []),
        }))
        .filter((r) => r.students.length > 0);
    }

    return [
      {
        classe: selectedClass,
        students: filterList(studentsByClass.get(selectedClass) || []),
      },
    ];
  }, [selectedClass, allClassNames, studentsByClass, search]);

  const totalDisplayedStudents = useMemo(
    () => activeRosters.reduce((acc, r) => acc + r.students.length, 0),
    [activeRosters]
  );

  const nonEmptyClassesCount = useMemo(
    () => allClassNames.filter((c) => (studentsByClass.get(c)?.length || 0) > 0).length,
    [allClassNames, studentsByClass]
  );

  const generatedDateStr = useMemo(
    () =>
      new Date().toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  const handleDownloadPdf = () => {
    const printableRosters =
      selectedClass === 'ALL_CLASSES'
        ? activeRosters
        : activeRosters.filter((r) => r.students.length > 0);

    if (printableRosters.length === 0) {
      notifyAction("Aucun élève inscrit à exporter pour cette sélection.");
      return;
    }

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 14;

    printableRosters.forEach((roster, rosterIndex) => {
      if (rosterIndex > 0) {
        doc.addPage();
      }

      // Top institutional header banner
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 26, 'F');
      doc.setFillColor(4, 120, 87);
      doc.rect(0, 24.5, pageWidth, 1.5, 'F');

      doc.setTextColor(148, 163, 184);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(
        normalizePdfText("BURKINA FASO · MINISTÈRE DE L'ÉDUCATION NATIONALE · ANNÉE SCOLAIRE " + CURRENT_SCHOOL_YEAR),
        marginX,
        7.5
      );

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(normalizePdfText(school.nom), marginX, 13.5);

      doc.setTextColor(203, 213, 225);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(
        normalizePdfText(`${school.adresse}, ${school.ville} · Tél : ${school.telephone}`),
        marginX,
        19.5
      );

      // Class Roster Summary Strip
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(marginX, 31, pageWidth - marginX * 2, 22, 2, 2, 'FD');

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text(
        normalizePdfText(`LISTE OFFICIELLE DES ÉLÈVES — CLASSE DE ${roster.classe.toUpperCase()}`),
        marginX + 4,
        38.5
      );

      doc.setTextColor(4, 120, 87);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      const countText = normalizePdfText(`Effectif : ${roster.students.length} élève(s)`);
      doc.text(countText, pageWidth - marginX - 4, 38.5, { align: 'right' });

      const metaParts: string[] = [
        `Session : ${CURRENT_SCHOOL_YEAR}`,
        `Éditée le : ${generatedDateStr}`,
      ];
      if (teacherName.trim()) metaParts.push(`Professeur : ${teacherName.trim()}`);
      if (roomName.trim()) metaParts.push(`Salle : ${roomName.trim()}`);

      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.text(normalizePdfText(metaParts.join('   ·   ')), marginX + 4, 46.5);

      // Build columns dynamically
      const headCols: string[] = ['N°', 'Matricule', 'Nom', 'Prénom(s)'];
      if (includeBirthDate) headCols.push('Né(e) le');
      if (includeParentContact) headCols.push('Parent & Téléphone');
      if (includeTeacherColumns) {
        headCols.push('Séance / Note 1', 'Séance / Note 2', 'Observations');
      }

      const bodyRows = roster.students.map((s, idx) => {
        const row: string[] = [
          String(idx + 1).padStart(2, '0'),
          normalizePdfText(s.matricule),
          normalizePdfText(s.nom.toUpperCase()),
          normalizePdfText(s.prenom),
        ];
        if (includeBirthDate) {
          row.push(normalizePdfText(formatBirthDate(s.dateNaissance)));
        }
        if (includeParentContact) {
          row.push(normalizePdfText(`${s.nomParent} (${s.telephoneParent})`));
        }
        if (includeTeacherColumns) {
          row.push('', '', '');
        }
        return row;
      });

      const columnStyles: Record<number, { cellWidth?: number; halign?: 'left' | 'center' | 'right'; font?: string }> = {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 27, font: 'courier' },
      };

      autoTable(doc, {
        startY: 57,
        margin: { left: marginX, right: marginX, bottom: 24 },
        head: [headCols.map((h) => normalizePdfText(h))],
        body: bodyRows,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 8.2,
          cellPadding: { top: 2.3, right: 2.5, bottom: 2.3, left: 2.5 },
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          lineWidth: 0.25,
          valign: 'middle',
        },
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles,
        didDrawPage: () => {
          doc.setDrawColor(226, 232, 240);
          doc.line(marginX, pageHeight - 15, pageWidth - marginX, pageHeight - 15);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(100, 116, 139);
          doc.text(
            normalizePdfText(
              `Document remis aux professeurs · ${school.nom} · ${roster.classe} (${CURRENT_SCHOOL_YEAR})`
            ),
            marginX,
            pageHeight - 10
          );
          doc.text(
            normalizePdfText(
              `Secrétariat (${resolvedStaff?.author || 'Administration'})`
            ),
            pageWidth - marginX,
            pageHeight - 10,
            { align: 'right' }
          );
        },
      });

      // Signature block below table if enough space on current page
      const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
      if (finalY < pageHeight - 36) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(51, 65, 85);
        doc.text(
          normalizePdfText(`Arrêté la présente liste à ${roster.students.length} élève(s).`),
          marginX,
          finalY + 9
        );
        doc.setFont('helvetica', 'normal');
        doc.text(
          normalizePdfText(`Visa du Secrétariat / Direction`),
          pageWidth - marginX,
          finalY + 9,
          { align: 'right' }
        );
      }
    });

    const filename =
      selectedClass === 'ALL_CLASSES'
        ? `Listes-Classes-Completes-${CURRENT_SCHOOL_YEAR}.pdf`
        : `Liste-Eleves-${sanitizeFileSegment(selectedClass)}-${CURRENT_SCHOOL_YEAR}.pdf`;

    doc.save(filename);

    SchoolStore.addAuditLog({
      typeAction: 'EXPORT_LISTE_CLASSE',
      auteur: resolvedStaff?.author || 'Secrétaire Principale',
      description: `Export PDF de la liste de classe (${selectedClass === 'ALL_CLASSES' ? 'Toutes les classes' : selectedClass}, ${totalDisplayedStudents} élève(s))`,
      details: { format: 'PDF', selectedClass, count: totalDisplayedStudents, scope },
      niveauGravite: 'INFO',
    });

    notifyAction(`Fichier PDF "${filename}" téléchargé.`);
  };

  const handleDownloadCsv = () => {
    const exportRosters =
      selectedClass === 'ALL_CLASSES'
        ? activeRosters
        : activeRosters.filter((r) => r.students.length > 0);

    if (exportRosters.length === 0) {
      notifyAction("Aucun élève inscrit à exporter pour cette sélection.");
      return;
    }

    const headers = ['N°', 'Classe', 'Matricule', 'Nom', 'Prénoms'];
    if (includeBirthDate) headers.push('Date de naissance');
    if (includeParentContact) headers.push('Nom du parent', 'Téléphone parent');
    headers.push('Session');

    const lines: string[] = [headers.map(escapeCsvCell).join(';')];
    exportRosters.forEach((roster) => {
      roster.students.forEach((s, idx) => {
        const cols = [
          String(idx + 1),
          roster.classe,
          s.matricule,
          s.nom.toUpperCase(),
          s.prenom,
        ];
        if (includeBirthDate) cols.push(formatBirthDate(s.dateNaissance));
        if (includeParentContact) cols.push(s.nomParent, s.telephoneParent);
        cols.push(s.anneeScolaire || CURRENT_SCHOOL_YEAR);
        lines.push(cols.map(escapeCsvCell).join(';'));
      });
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const filename =
      selectedClass === 'ALL_CLASSES'
        ? `Listes-Classes-Completes-${CURRENT_SCHOOL_YEAR}.csv`
        : `Liste-Eleves-${sanitizeFileSegment(selectedClass)}-${CURRENT_SCHOOL_YEAR}.csv`;

    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    SchoolStore.addAuditLog({
      typeAction: 'EXPORT_LISTE_CLASSE',
      auteur: resolvedStaff?.author || 'Secrétaire Principale',
      description: `Export Excel/CSV de la liste de classe (${selectedClass === 'ALL_CLASSES' ? 'Toutes les classes' : selectedClass}, ${totalDisplayedStudents} élève(s))`,
      details: { format: 'CSV', selectedClass, count: totalDisplayedStudents, scope },
      niveauGravite: 'INFO',
    });

    notifyAction(`Fichier Excel/CSV "${filename}" téléchargé.`);
  };

  const handlePrint = () => {
    SchoolStore.addAuditLog({
      typeAction: 'EXPORT_LISTE_CLASSE',
      auteur: resolvedStaff?.author || 'Secrétaire Principale',
      description: `Impression de la liste de classe (${selectedClass === 'ALL_CLASSES' ? 'Toutes les classes' : selectedClass}, ${totalDisplayedStudents} élève(s))`,
      details: { format: 'IMPRESSION', selectedClass, count: totalDisplayedStudents, scope },
      niveauGravite: 'INFO',
    });
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header (hidden on print) */}
      <div className="no-print bg-white p-5 rounded-2xl border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <span>Secrétariat</span>
            <span aria-hidden="true">·</span>
            <span>Clôture des inscriptions {CURRENT_SCHOOL_YEAR}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-emerald-700 font-semibold">
              {scopedStudents.length} élèves éligibles sur {nonEmptyClassesCount} classes
            </span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-emerald-700 shrink-0" />
            <span>Listes Officielles par Classe (Remise aux Professeurs)</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={totalDisplayedStudents === 0}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Télécharger la Liste (PDF)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={totalDisplayedStudents === 0}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>Télécharger Excel (CSV)</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            disabled={totalDisplayedStudents === 0}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>Imprimer pour Professeurs</span>
          </button>
        </div>
      </div>

      {exportFeedback && (
        <div className="no-print bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{exportFeedback}</span>
        </div>
      )}

      {/* Workspace Split: Left Class Selector Rail + Right Filter & Printable Sheet */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Rail: Class Selector (hidden on print) */}
        <aside className="no-print lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <span className="text-xs font-bold text-slate-900">Choisir une classe</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {allClassNames.length} niveaux
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSelectedClass('ALL_CLASSES')}
            className={`w-full px-3 py-2.5 rounded-xl text-left text-xs font-semibold transition-colors flex items-center justify-between cursor-pointer ${
              selectedClass === 'ALL_CLASSES'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Toutes les classes</span>
            </span>
            <span className="font-mono tabular-nums text-[11px]">
              {scopedStudents.length}
            </span>
          </button>

          <div className="space-y-1 max-h-[520px] overflow-y-auto pr-1">
            {allClassNames.map((classeName) => {
              const count = studentsByClass.get(classeName)?.length || 0;
              const isActive = selectedClass === classeName;
              return (
                <button
                  key={classeName}
                  type="button"
                  onClick={() => setSelectedClass(classeName)}
                  className={`w-full px-3 py-2 rounded-lg text-left text-xs font-medium transition-colors flex items-center justify-between cursor-pointer ${
                    isActive
                      ? 'bg-emerald-700 text-white font-semibold'
                      : count > 0
                      ? 'text-slate-800 hover:bg-slate-100'
                      : 'text-slate-400 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{classeName}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isActive ? 'text-emerald-100' : count > 0 ? 'text-slate-600' : 'text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Area: Sheet Settings (no-print) + Printable Official Roster */}
        <div className="lg:col-span-9 space-y-5">
          {/* Options & Teacher Sheet Customization (hidden on print) */}
          <div className="no-print bg-white rounded-2xl border border-slate-200 p-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-4 relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Search className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrer un élève dans la liste..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="sm:col-span-4">
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as RosterScope)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  aria-label="Périmètre des inscriptions"
                >
                  <option value="CONFIRMED">
                    Inscrits définitifs {CURRENT_SCHOOL_YEAR} (Fin d&apos;inscriptions)
                  </option>
                  <option value="ALL_CURRENT_YEAR">
                    Tous les dossiers {CURRENT_SCHOOL_YEAR} (y compris en attente)
                  </option>
                  <option value="ALL">Toutes les sessions confondues</option>
                </select>
              </div>

              <div className="sm:col-span-4">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortMode)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  aria-label="Ordre de tri"
                >
                  <option value="NAME">Tri alphabétique (Nom A → Z)</option>
                  <option value="MATRICULE">Tri par matricule</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Professeur destinataire / Titulaire (facultatif)
                </label>
                <input
                  type="text"
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                  placeholder="Ex : M. Traoré Ibrahim (Mathématiques)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Salle de classe attribuée (facultatif)
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Ex : Bâtiment A · Salle 104"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 text-slate-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBirthDate}
                  onChange={(e) => setIncludeBirthDate(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Afficher la date de naissance</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTeacherColumns}
                  onChange={(e) => setIncludeTeacherColumns(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Ajouter colonnes d&apos;appel / notes pour les professeurs</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeParentContact}
                  onChange={(e) => setIncludeParentContact(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Inclure le contact du parent</span>
              </label>
            </div>
          </div>

          {/* Printable Roster Document(s) */}
          {activeRosters.length === 0 || (selectedClass === 'ALL_CLASSES' && totalDisplayedStudents === 0) ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
              <Users className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Aucun élève trouvé pour cette sélection
              </p>
              <p className="text-xs text-slate-500">
                Vérifiez la classe choisie, effacez la recherche ou ajustez le filtre de session.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {activeRosters.map((roster) => (
                <section
                  key={roster.classe}
                  className="printable-roster roster-page-break bg-white rounded-2xl border border-slate-200 p-6 sm:p-8"
                >
                  {/* Institutional Document Header */}
                  <div className="border-b-2 border-slate-900 pb-4 mb-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-semibold text-slate-500">
                        Burkina Faso · Ministère de l&apos;Éducation Nationale · Année scolaire {CURRENT_SCHOOL_YEAR}
                      </p>
                      <h3 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                        {school.nom}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {school.adresse}, {school.ville} · Tél : {school.telephone}
                      </p>
                    </div>

                    <div className="sm:text-right shrink-0">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Fiche officielle des effectifs
                      </p>
                      <p className="text-xl font-extrabold text-slate-900">
                        Classe de {roster.classe}
                      </p>
                      <p className="text-xs font-mono tabular-nums font-bold text-emerald-700 mt-0.5">
                        Effectif total : {roster.students.length} élève{roster.students.length > 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>

                  {/* Metadata Line */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 mb-4 pb-3 border-b border-slate-200">
                    <span>Session : {CURRENT_SCHOOL_YEAR}</span>
                    <span aria-hidden="true">·</span>
                    <span>Éditée le {generatedDateStr}</span>
                    {teacherName.trim() && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-900">
                          Professeur : {teacherName.trim()}
                        </span>
                      </>
                    )}
                    {roomName.trim() && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-900">
                          Salle : {roomName.trim()}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Roster Table */}
                  {roster.students.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                      Aucun élève inscrit en {roster.classe} pour les critères sélectionnés.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-900 text-white">
                            <th className="py-2.5 px-3 border border-slate-800 w-10 text-center font-semibold">
                              N°
                            </th>
                            <th className="py-2.5 px-3 border border-slate-800 font-semibold">
                              Matricule
                            </th>
                            <th className="py-2.5 px-3 border border-slate-800 font-semibold">
                              Nom
                            </th>
                            <th className="py-2.5 px-3 border border-slate-800 font-semibold">
                              Prénom(s)
                            </th>
                            {includeBirthDate && (
                              <th className="py-2.5 px-3 border border-slate-800 font-semibold">
                                Né(e) le
                              </th>
                            )}
                            {includeParentContact && (
                              <th className="py-2.5 px-3 border border-slate-800 font-semibold">
                                Parent &amp; Téléphone
                              </th>
                            )}
                            {includeTeacherColumns && (
                              <>
                                <th className="py-2.5 px-2.5 border border-slate-800 w-24 text-center font-semibold">
                                  Séance / Note 1
                                </th>
                                <th className="py-2.5 px-2.5 border border-slate-800 w-24 text-center font-semibold">
                                  Séance / Note 2
                                </th>
                                <th className="py-2.5 px-2.5 border border-slate-800 w-28 text-center font-semibold">
                                  Observations
                                </th>
                              </>
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {roster.students.map((student, idx) => (
                            <tr
                              key={student.id}
                              className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}
                            >
                              <td className="py-2 px-3 border border-slate-200 text-center font-mono tabular-nums text-slate-600">
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-2 px-3 border border-slate-200 font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                                {student.matricule}
                              </td>
                              <td className="py-2 px-3 border border-slate-200 font-bold text-slate-900">
                                {student.nom.toUpperCase()}
                              </td>
                              <td className="py-2 px-3 border border-slate-200 text-slate-800">
                                {student.prenom}
                              </td>
                              {includeBirthDate && (
                                <td className="py-2 px-3 border border-slate-200 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                  {formatBirthDate(student.dateNaissance)}
                                </td>
                              )}
                              {includeParentContact && (
                                <td className="py-2 px-3 border border-slate-200 text-slate-600">
                                  {student.nomParent} ·{' '}
                                  <span className="font-mono tabular-nums">
                                    {student.telephoneParent}
                                  </span>
                                </td>
                              )}
                              {includeTeacherColumns && (
                                <>
                                  <td className="py-2 px-2.5 border border-slate-200" />
                                  <td className="py-2 px-2.5 border border-slate-200" />
                                  <td className="py-2 px-2.5 border border-slate-200" />
                                </>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Footer / Signature Block */}
                  <div className="mt-6 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600">
                    <p>
                      Arrêtée la présente liste de la classe de{' '}
                      <strong className="text-slate-900">{roster.classe}</strong> à{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {roster.students.length}
                      </strong>{' '}
                      élève{roster.students.length > 1 ? 's' : ''}.
                    </p>
                    <div className="sm:text-right">
                      <p className="font-semibold text-slate-800">
                        Visa du Secrétariat / Direction
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Établi par : {resolvedStaff?.author || 'Secrétariat'}
                      </p>
                    </div>
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
