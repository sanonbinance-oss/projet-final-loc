import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const OUTPUT_PATH = path.resolve(process.cwd(), 'public/edupay-scolarite-analyse-mcd-mld-mpd.pdf');

const FONT_REGULAR = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf';
const FONT_BOLD = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf';
const FONT_MONO = '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf';

const C = {
  navy: '#0F172A',
  slate: '#334155',
  muted: '#64748B',
  emerald: '#047857',
  emeraldSoft: '#ECFDF5',
  emeraldBorder: '#A7F3D0',
  blue: '#1D4ED8',
  blueSoft: '#EFF6FF',
  blueBorder: '#BFDBFE',
  amber: '#B45309',
  amberSoft: '#FFFBEB',
  amberBorder: '#FDE68A',
  border: '#CBD5E1',
  line: '#E2E8F0',
  bgLight: '#F8FAFC',
  white: '#FFFFFF',
};

function ensureDir(filePath: string) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function drawHeader(doc: PDFKit.PDFDocument, subtitle: string) {
  doc.save();
  doc.rect(0, 0, doc.page.width, 58).fill(C.navy);
  doc.rect(0, 55, doc.page.width, 3).fill(C.emerald);

  doc
    .fillColor(C.white)
    .font('SansBold')
    .fontSize(12.2)
    .text('EDUPAY SCOLARITÉ — ANALYSE & CONCEPTION BDD', 38, 14, { lineBreak: false });

  doc
    .fillColor('#94A3B8')
    .font('Sans')
    .fontSize(8.5)
    .text(subtitle, 38, 33, { lineBreak: false });

  const badgeText = 'MERISE · MCD · MLD · MPD';
  doc.font('SansBold').fontSize(8);
  const bw = doc.widthOfString(badgeText);
  doc
    .fillColor('#34D399')
    .text(badgeText, doc.page.width - 38 - bw, 16, { lineBreak: false });
  doc.restore();
}

function drawSection(doc: PDFKit.PDFDocument, badge: string, title: string, y: number): number {
  doc.save();
  doc.roundedRect(38, y, 22, 20, 4).fill(C.emerald);
  doc
    .fillColor(C.white)
    .font('SansBold')
    .fontSize(9.5)
    .text(badge, 38, y + 5, { width: 22, align: 'center', lineBreak: false });

  doc
    .fillColor(C.navy)
    .font('SansBold')
    .fontSize(11.5)
    .text(title, 68, y + 4, { lineBreak: false });

  doc
    .moveTo(38, y + 25)
    .lineTo(doc.page.width - 38, y + 25)
    .lineWidth(1)
    .strokeColor(C.line)
    .stroke();
  doc.restore();
  return y + 32;
}

function drawBox(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  title: string,
  lines: string[],
  accent = C.emerald,
  bg = C.bgLight,
  border = C.line
): number {
  const padX = 11;
  const innerW = w - padX * 2;

  doc.font('SansBold').fontSize(9.3);
  const titleH = doc.heightOfString(title, { width: innerW, lineGap: 1.5 });

  let h = 10 + titleH + 6;
  doc.font('Sans').fontSize(8.3);
  for (const line of lines) {
    h += doc.heightOfString(`• ${line}`, { width: innerW, lineGap: 1.8 }) + 3.5;
  }
  h += 7;

  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke(bg, border);
  doc.rect(x, y, 3.5, h).fill(accent);

  doc
    .fillColor(C.navy)
    .font('SansBold')
    .fontSize(9.3)
    .text(title, x + padX, y + 9, { width: innerW, lineGap: 1.5 });

  let cy = y + 10 + titleH + 6;
  doc.fillColor(C.slate).font('Sans').fontSize(8.3);
  for (const line of lines) {
    const lh = doc.heightOfString(`• ${line}`, { width: innerW, lineGap: 1.8 });
    doc.text(`• ${line}`, x + padX, cy, { width: innerW, lineGap: 1.8 });
    cy += lh + 3.5;
  }
  doc.restore();
  return y + h;
}

function drawMcdEntity(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  name: string,
  pk: string,
  attrs: string[],
  headerBg = C.navy
): { cx: number; cy: number; x: number; y: number; w: number; h: number } {
  const lineH = 10.5;
  const h = 21 + 12 + attrs.length * lineH + 6;

  doc.save();
  doc.roundedRect(x, y, w, h, 4).fillAndStroke(C.white, C.navy);
  doc.roundedRect(x, y, w, 18, 4).fill(headerBg);
  doc.rect(x, y + 12, w, 6).fill(headerBg);
  doc
    .fillColor(C.white)
    .font('SansBold')
    .fontSize(7.6)
    .text(name, x + 3, y + 5, { width: w - 6, align: 'center', lineBreak: false });

  doc
    .fillColor(C.navy)
    .font('SansBold')
    .fontSize(7.3)
    .text(pk, x + 6, y + 22, { underline: true, lineBreak: false });

  let cy = y + 33;
  doc.fillColor(C.slate).font('Sans').fontSize(7.0);
  for (const attr of attrs) {
    doc.text(attr, x + 6, cy, { lineBreak: false });
    cy += lineH;
  }
  doc.restore();

  return { cx: x + w / 2, cy: y + h / 2, x, y, w, h };
}

function drawMcdAssoc(
  doc: PDFKit.PDFDocument,
  cx: number,
  cy: number,
  w: number,
  h: number,
  verb: string
) {
  doc.save();
  doc.roundedRect(cx - w / 2, cy - h / 2, w, h, h / 2).fillAndStroke(C.emeraldSoft, C.emerald);
  doc
    .fillColor(C.emerald)
    .font('SansBold')
    .fontSize(6.8)
    .text(verb, cx - w / 2 + 2, cy - 3.6, { width: w - 4, align: 'center', lineBreak: false });
  doc.restore();
}

function drawConnector(
  doc: PDFKit.PDFDocument,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  card1: string,
  card2: string,
  c1Offset: [number, number],
  c2Offset: [number, number]
) {
  doc.save();
  doc
    .moveTo(x1, y1)
    .lineTo(x2, y2)
    .lineWidth(1.1)
    .strokeColor('#64748B')
    .stroke();

  doc.fillColor(C.blue).font('SansBold').fontSize(7.2);
  if (card1) doc.text(card1, x1 + c1Offset[0], y1 + c1Offset[1], { lineBreak: false });
  if (card2) doc.text(card2, x2 + c2Offset[0], y2 + c2Offset[1], { lineBreak: false });
  doc.restore();
}

function drawMldCard(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  title: string,
  fk: string,
  schema: string
): number {
  const innerW = w - 18;
  doc.font('Sans').fontSize(7.3);
  const fkH = doc.heightOfString(fk, { width: innerW, lineGap: 1.2 });
  doc.font('Mono').fontSize(7.3);
  const schemaH = doc.heightOfString(schema, { width: innerW, lineGap: 1.6 });

  const boxH = 18 + fkH + 4 + schemaH + 8;

  doc.save();
  doc.roundedRect(x, y, w, boxH, 4).fillAndStroke(C.white, C.line);
  doc.rect(x, y, 3.2, boxH).fill(C.navy);
  doc.fillColor(C.navy).font('SansBold').fontSize(8.4).text(title, x + 9, y + 5, { lineBreak: false });
  doc.fillColor(C.emerald).font('Sans').fontSize(7.3).text(fk, x + 9, y + 17, {
    width: innerW,
    lineGap: 1.2,
  });
  doc.fillColor(C.slate).font('Mono').fontSize(7.3).text(schema, x + 9, y + 17 + fkH + 4, {
    width: innerW,
    lineGap: 1.6,
  });
  doc.restore();
  return y + boxH;
}

function drawMpdTable(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  tableName: string,
  subtitle: string,
  rows: Array<[string, string, string]>
): number {
  const col1 = Math.round(w * 0.30);
  const col2 = Math.round(w * 0.27);
  const col3 = w - col1 - col2;
  const headH = 21;
  const subHeadH = 15;

  const rowHeights = rows.map((r) => {
    doc.font('Mono').fontSize(7.0);
    const h1 = doc.heightOfString(r[0], { width: col1 - 12, lineGap: 1.2 });
    doc.font('Mono').fontSize(6.9);
    const h2 = doc.heightOfString(r[1], { width: col2 - 10, lineGap: 1.2 });
    doc.font('Sans').fontSize(7.1);
    const h3 = doc.heightOfString(r[2], { width: col3 - 12, lineGap: 1.2 });
    return Math.max(13.5, Math.max(h1, h2, h3) + 6);
  });

  const totalH = headH + subHeadH + rowHeights.reduce((a, b) => a + b, 0);

  doc.save();
  doc.roundedRect(x, y, w, totalH, 5).fillAndStroke(C.white, C.border);
  doc.rect(x, y, w, headH).fill(C.navy);
  doc
    .fillColor(C.white)
    .font('SansBold')
    .fontSize(8.7)
    .text(tableName, x + 8, y + 5.5, { lineBreak: false });

  doc.font('Sans').fontSize(7.5);
  const sw = doc.widthOfString(subtitle);
  doc
    .fillColor('#34D399')
    .text(subtitle, x + w - 8 - sw, y + 6.5, { lineBreak: false });

  const chY = y + headH;
  doc.rect(x, chY, w, subHeadH).fill('#F1F5F9');
  doc.fillColor(C.navy).font('SansBold').fontSize(7.4);
  doc.text('Colonne SQL', x + 7, chY + 4, { lineBreak: false });
  doc.text('Type Physique', x + col1 + 5, chY + 4, { lineBreak: false });
  doc.text('Contraintes & Index', x + col1 + col2 + 5, chY + 4, { lineBreak: false });

  let ry = chY + subHeadH;
  rows.forEach((r, idx) => {
    const rh = rowHeights[idx];
    if (idx % 2 === 1) {
      doc.rect(x + 0.5, ry, w - 1, rh).fill('#FAFAFA');
    }
    doc
      .moveTo(x, ry)
      .lineTo(x + w, ry)
      .lineWidth(0.5)
      .strokeColor(C.line)
      .stroke();

    doc.fillColor(C.navy).font('Mono').fontSize(7.0).text(r[0], x + 7, ry + 3.2, {
      width: col1 - 12,
      lineGap: 1.2,
    });
    doc.fillColor(C.blue).font('Mono').fontSize(6.9).text(r[1], x + col1 + 5, ry + 3.2, {
      width: col2 - 10,
      lineGap: 1.2,
    });
    doc.fillColor(C.slate).font('Sans').fontSize(7.1).text(r[2], x + col1 + col2 + 5, ry + 3.2, {
      width: col3 - 12,
      lineGap: 1.2,
    });
    ry += rh;
  });

  doc.restore();
  return y + totalH;
}

function drawFooters(doc: PDFKit.PDFDocument) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const by = doc.page.height - 26;
    doc.save();
    doc
      .moveTo(38, by - 6)
      .lineTo(doc.page.width - 38, by - 6)
      .lineWidth(0.7)
      .strokeColor(C.line)
      .stroke();
    doc
      .fillColor(C.muted)
      .font('Sans')
      .fontSize(7.7)
      .text(
        'EduPay Scolarité · Analyse Merise (MCD / MLD / MPD) — PostgreSQL & Architecture Full-Stack',
        38,
        by,
        { lineBreak: false }
      );
    const pageLabel = `Page ${i + 1} / ${range.count}`;
    doc.font('SansBold').fontSize(7.9);
    const plw = doc.widthOfString(pageLabel);
    doc
      .fillColor(C.navy)
      .text(pageLabel, doc.page.width - 38 - plw, by, { lineBreak: false });
    doc.restore();
  }
}

async function generatePdf() {
  ensureDir(OUTPUT_PATH);

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 20, bottom: 20, left: 38, right: 38 },
    bufferPages: true,
    info: {
      Title: 'EduPay Scolarite - Analyse Merise MCD, MLD et MPD',
      Author: 'EduPay Scolarite',
      Subject: 'Dossier universitaire d analyse et de conception de la base de donnees PostgreSQL',
    },
  });

  doc.registerFont('Sans', FONT_REGULAR);
  doc.registerFont('SansBold', FONT_BOLD);
  doc.registerFont('Mono', fs.existsSync(FONT_MONO) ? FONT_MONO : FONT_REGULAR);

  const stream = fs.createWriteStream(OUTPUT_PATH);
  doc.pipe(stream);

  const pageW = doc.page.width;
  const contentW = pageW - 76;
  const halfW = (contentW - 12) / 2;

  // =========================================================================
  // PAGE 1 : PRÉSENTATION DE L'ANALYSE, ACTEURS & RÈGLES DE GESTION
  // =========================================================================
  drawHeader(doc, '1. Analyse du système, acteurs, architecture technique et règles de gestion Merise');

  let y = 70;
  const heroText =
    "Ce document présente la modélisation complète de la base de données PostgreSQL de l’application EduPay Scolarité selon la méthode Merise : Modèle Conceptuel de Données (MCD), Modèle Logique de Données (MLD), Modèle Physique de Données (MPD) et dictionnaire des données. L’application gère les pré-inscriptions avec pièces justificatives binaires, le cloisonnement multi-familles, les encaissements Mobile Money et espèces au guichet, les quittances signées par QR code, l’audit de sécurité et l’assistant IA.";
  doc.font('Sans').fontSize(8.5);
  const heroTextH = doc.heightOfString(heroText, { width: contentW - 24, lineGap: 1.8 });
  const heroH = 44 + heroTextH + 10;

  doc.save();
  doc.roundedRect(38, y, contentW, heroH, 6).fillAndStroke(C.emeraldSoft, C.emeraldBorder);
  doc
    .fillColor(C.emerald)
    .font('SansBold')
    .fontSize(8.4)
    .text('OBJET DU DOSSIER D’ANALYSE', 50, y + 10, { lineBreak: false });
  doc
    .fillColor(C.navy)
    .font('SansBold')
    .fontSize(13)
    .text('Système de Gestion des Admissions, Inscriptions & Paiements Scolaires', 50, y + 23, {
      lineBreak: false,
    });
  doc
    .fillColor(C.slate)
    .font('Sans')
    .fontSize(8.5)
    .text(heroText, 50, y + 42, { width: contentW - 24, lineGap: 1.8 });
  doc.restore();
  y += heroH + 12;

  y = drawSection(doc, '1', 'Identification des Acteurs & Architecture 3-Tiers', y);

  const b1 = drawBox(
    doc,
    38,
    y,
    halfW,
    'Acteurs & Habilitations (RBAC)',
    [
      'Parent d’élève : crée son espace privé (téléphone normalisé unique), dépose des demandes d’admission (bulletin + extrait), paie par Mobile Money et télécharge ses quittances.',
      'Caissier / Intendant : encaisse les frais en espèces au guichet, vérifie les règlements Mobile Money et imprime les reçus.',
      'Secrétaire : instruit les admissions (acceptation avec génération de matricule ou refus motivé), gère les élèves, tarifs et notes de l’Assistant IA.',
      'Directeur : dispose des droits complets, gère les comptes agents, réinitialise les codes PIN et administre la base.',
    ],
    C.navy
  );

  const b2 = drawBox(
    doc,
    38 + halfW + 12,
    y,
    halfW,
    'Architecture Technique Implémentée',
    [
      'Couche Présentation (Front-End) : SPA React 19 + TypeScript + Tailwind CSS + graphiques temps réel D3.js (taux de recouvrement).',
      'Couche Métier & Sécurité (Back-End) : API REST Node.js / Express avec authentification par jetons HMAC-SHA256, hachage scrypt et vérification anti-fraude des quittances.',
      'Couche Persistance (SGBD) : PostgreSQL (11 tables relationnelles, 7 types ENUM, colonne générée STORED, stockage binaire BYTEA pour PDF/images).',
      'Couche Intelligence Artificielle : API Google Gemini connectée en direct aux tarifs et consignes administratives.',
    ],
    C.emerald
  );

  y = Math.max(b1, b2) + 12;

  y = drawSection(doc, '2', 'Règles de Gestion Métier (Base de la Modélisation)', y);

  const rg1 = drawBox(
    doc,
    38,
    y,
    halfW,
    'Règles RG1 à RG5 (Familles, Admissions & Élèves)',
    [
      'RG1 — Isolation famille : un compte parent est identifié de manière unique par son numéro de téléphone normalisé ; un parent ne consulte que ses propres demandes, élèves et paiements.',
      'RG2 — Récupération sécurisée : un parent peut recevoir un code OTP à 6 chiffres valable 15 minutes (5 essais max) tracé dans reinitialisations_mdp.',
      'RG3 — Admission → Élève : l’acceptation d’une demande génère automatiquement un élève avec matricule unique (EDU-XX-XXXX) et référence la demande d’origine.',
      'RG4 — Pièces justificatives : chaque demande peut contenir un bulletin et un extrait de naissance stockés en binaire (BYTEA, ≤ 3,5 Mo).',
      'RG5 — Réinscription annuelle : un élève ne peut posséder qu’une seule inscription par année scolaire (contrainte UNIQUE sur eleve_id + annee_scolaire).',
    ],
    C.blue,
    C.blueSoft,
    C.blueBorder
  );

  const rg2 = drawBox(
    doc,
    38 + halfW + 12,
    y,
    halfW,
    'Règles RG6 à RG10 (Tarifs, Paiements & Sécurité)',
    [
      'RG6 — Grille tarifaire : un tarif est unique par couple (annee_scolaire, niveau). Le total_exigible est calculé automatiquement en base (scolarite + inscription + annexes).',
      'RG7 — Paiements & Dons : tout versement possède une référence de quittance unique, un montant total > 0 ventilé entre part scolarité et don solidaire.',
      'RG8 — Double canal d’encaissement : un paiement Mobile Money en ligne démarre en statut EN_ATTENTE_VERIFICATION ; un encaissement guichet est immédiatement SUCCES.',
      'RG9 — Anti-fraude QR : la signature HMAC-SHA256 est recalculée côté serveur à partir de (reference, matricule, montant_total) lors du scan du QR code.',
      'RG10 — Traçabilité & IA : toute action sensible écrit un événement horodaté dans journal_activites ; les consignes actives de instructions_ia guident l’assistant IA.',
    ],
    C.amber,
    C.amberSoft,
    C.amberBorder
  );

  void Math.max(rg1, rg2);

  // =========================================================================
  // PAGE 2 : MODÈLE CONCEPTUEL DE DONNÉES (MCD — SCHÉMA ENTITÉ-ASSOCIATION)
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '2. Modèle Conceptuel de Données (MCD — Schéma Entité-Association Merise)');

  y = 68;
  y = drawSection(doc, '3', 'Diagramme Entité-Association (MCD) & Cardinalités', y);

  const canvasY = y;
  const canvasH = 576;
  doc.save();
  doc.roundedRect(38, canvasY, contentW, canvasH, 6).fillAndStroke('#F8FAFC', C.border);
  doc.restore();

  // 3x3 clean Merise grid with generous gaps (x1=46..174, x2=232..368, x3=424..550)
  // ROW 1 (y = canvasY + 12)
  const eReset = drawMcdEntity(
    doc,
    46,
    canvasY + 14,
    128,
    'REINITIALISATION_MDP',
    'id_reset',
    ['code_hash', 'attempts, expires_at', 'used_at, created_at']
  );

  const eParent = drawMcdEntity(
    doc,
    232,
    canvasY + 14,
    136,
    'COMPTE_PARENT',
    'id_parent',
    ['nom_complet', 'telephone_normalise', 'email, est_actif', 'mot_de_passe_hash']
  );

  const eDemande = drawMcdEntity(
    doc,
    424,
    canvasY + 14,
    126,
    'DEMANDE_ADMISSION',
    'id_demande',
    ['nom_enfant, prenom', 'classe_demandee, annee', 'decision_bulletin, moy.', 'statut_admission, motif']
  );

  // ROW 2 (y = canvasY + 158)
  const ePaiement = drawMcdEntity(
    doc,
    46,
    canvasY + 162,
    128,
    'PAIEMENT',
    'id_paiement',
    ['reference_quittance', 'montant_total, don', 'mode_paiement, canal', 'statut_paiement, date']
  );

  const eEleve = drawMcdEntity(
    doc,
    232,
    canvasY + 156,
    136,
    'ELEVE',
    'id_eleve',
    ['matricule (alt. key)', 'nom, prenom, classe', 'scolarite_totale', 'montant_paye, don_total', 'statut_reinscription']
  );

  const eDoc = drawMcdEntity(
    doc,
    424,
    canvasY + 162,
    126,
    'FICHIER_DOCUMENT',
    'id_document',
    ['doc_type', 'file_name, mime_type', 'size_bytes, content_data']
  );

  // ROW 3 (y = canvasY + 322)
  const eUser = drawMcdEntity(
    doc,
    46,
    canvasY + 322,
    128,
    'UTILISATEUR',
    'id_utilisateur',
    ['nom_complet, email', 'pin_hash, telephone', 'role_utilisateur, est_actif'],
    C.emerald
  );

  const eInsc = drawMcdEntity(
    doc,
    232,
    canvasY + 322,
    136,
    'INSCRIPTION_ANNUELLE',
    'id_inscription',
    ['annee_scolaire, classe', 'scolarite_totale', 'montant_paye, statut']
  );

  const eTarif = drawMcdEntity(
    doc,
    424,
    canvasY + 322,
    126,
    'TARIF_SCOLARITE',
    'id_tarif',
    ['annee_scolaire, niveau', 'montant_scolarite', 'frais_inscr, annexes', 'total_exigible (calculé)'],
    C.blue
  );

  // ROW 4: Autonomous Entities (Audit & IA)
  drawMcdEntity(
    doc,
    46,
    canvasY + 454,
    244,
    'JOURNAL_ACTIVITE (Audit Sécurité)',
    'id_log',
    ['date_action, type_action, auteur, description, details (JSONB)', 'niveau_gravite (INFO | AVERTISSEMENT | CRITIQUE)'],
    '#475569'
  );

  drawMcdEntity(
    doc,
    306,
    canvasY + 454,
    244,
    'INSTRUCTION_IA (Base Connaissances IA)',
    'id_instruction',
    ['categorie, titre, contenu, auteur, est_actif', 'date_creation, date_modification'],
    C.emerald
  );

  // Non-overlapping Connectors & Associations
  // 1. REINITIALISATION_MDP <-> COMPTE_PARENT (horizontal Row 1 left-center)
  drawConnector(doc, eReset.x + eReset.w, eReset.y + 42, eParent.x, eParent.y + 42, '1,1', '0,n', [3, -15], [-16, -15]);
  drawMcdAssoc(doc, 203, eReset.y + 42, 46, 15, 'SOLLICITE');

  // 2. COMPTE_PARENT <-> DEMANDE_ADMISSION (horizontal Row 1 center-right)
  drawConnector(doc, eParent.x + eParent.w, eParent.y + 42, eDemande.x, eDemande.y + 42, '1,n', '1,1', [3, -15], [-16, -15]);
  drawMcdAssoc(doc, 396, eParent.y + 42, 42, 15, 'DÉPOSE');

  // 3. DEMANDE_ADMISSION <-> FICHIER_DOCUMENT (vertical Right)
  drawConnector(doc, eDemande.cx, eDemande.y + eDemande.h, eDoc.cx, eDoc.y, '0,n', '0,1', [6, 5], [6, -13]);
  drawMcdAssoc(doc, eDemande.cx, (eDemande.y + eDemande.h + eDoc.y) / 2, 54, 15, 'CONTIENT');

  // 4. COMPTE_PARENT <-> ELEVE (vertical Center)
  drawConnector(doc, eParent.cx, eParent.y + eParent.h, eEleve.cx, eEleve.y, '0,n', '0,1', [6, 5], [6, -13]);
  drawMcdAssoc(doc, eParent.cx, (eParent.y + eParent.h + eEleve.y) / 2, 46, 15, 'TUTEUR');

  // 5. DEMANDE_ADMISSION <-> ELEVE (clean diagonal R1C3 -> R2C2)
  drawConnector(doc, eDemande.x, eDemande.y + eDemande.h - 6, eEleve.x + eEleve.w, eEleve.y + 18, '0,1', '0,1', [-18, -11], [4, 2]);
  drawMcdAssoc(doc, 396, canvasY + 132, 44, 15, 'GÉNÈRE');

  // 6. COMPTE_PARENT <-> PAIEMENT (clean diagonal R1C2 -> R2C1)
  drawConnector(doc, eParent.x, eParent.y + eParent.h - 6, ePaiement.x + ePaiement.w, ePaiement.y + 18, '0,n', '0,1', [-18, -11], [4, 2]);
  drawMcdAssoc(doc, 203, canvasY + 132, 42, 15, 'INITIE');

  // 7. PAIEMENT <-> ELEVE (horizontal Row 2 left-center)
  drawConnector(doc, ePaiement.x + ePaiement.w, ePaiement.y + 48, eEleve.x, eEleve.y + 54, '1,1', '0,n', [3, -15], [-16, -15]);
  drawMcdAssoc(doc, 203, ePaiement.y + 51, 46, 15, 'CONCERNE');

  // 8. PAIEMENT <-> UTILISATEUR (vertical Left)
  drawConnector(doc, ePaiement.cx, ePaiement.y + ePaiement.h, eUser.cx, eUser.y, '0,1', '0,n', [6, 5], [6, -13]);
  drawMcdAssoc(doc, ePaiement.cx, (ePaiement.y + ePaiement.h + eUser.y) / 2, 52, 15, 'ENCAISSE');

  // 9. ELEVE <-> INSCRIPTION_ANNUELLE (vertical Center)
  drawConnector(doc, eEleve.cx, eEleve.y + eEleve.h, eInsc.cx, eInsc.y, '1,n', '1,1', [6, 5], [6, -13]);
  drawMcdAssoc(doc, eEleve.cx, (eEleve.y + eEleve.h + eInsc.y) / 2, 42, 15, 'SUIT');

  // 10. UTILISATEUR <-> INSCRIPTION_ANNUELLE (horizontal Row 3 left-center)
  drawConnector(doc, eUser.x + eUser.w, eUser.y + 42, eInsc.x, eInsc.y + 42, '0,n', '0,1', [3, -15], [-16, -15]);
  drawMcdAssoc(doc, 203, eUser.y + 42, 44, 15, 'VALIDE');

  // 11. ELEVE <-> TARIF_SCOLARITE (clean diagonal R2C2 -> R3C3)
  drawConnector(doc, eEleve.x + eEleve.w, eEleve.y + eEleve.h - 10, eTarif.x, eTarif.y + 20, '0,n', '1,1', [4, 3], [-18, -10]);
  drawMcdAssoc(doc, 396, canvasY + 292, 50, 15, 'APPLIQUE');

  // Reference note inside canvas bottom
  doc.save();
  doc
    .fillColor(C.muted)
    .font('Sans')
    .fontSize(7.5)
    .text(
      "Note : Les cardinalités (min,max) suivent la norme Merise française. Ex. : Un ELEVE fait l'objet de (0,n) PAIEMENT(s) et un PAIEMENT concerne (1,1) ELEVE. JOURNAL_ACTIVITE et INSTRUCTION_IA sont des entités transverses d’audit et de base de connaissances IA.",
      46,
      canvasY + 536,
      { width: contentW - 16, lineGap: 1.5 }
    );
  doc.restore();

  y = canvasY + canvasH + 10;
  drawBox(
    doc,
    38,
    y,
    contentW,
    'Synthèse de la Structuration Conceptuelle (3ème Forme Normale)',
    [
      'Séparation nette entre les dossiers de pré-inscription (DEMANDE_ADMISSION) et les élèves officiellement admis (ELEVE) pour ne pas mélanger demandes en attente/refusées et effectifs scolaires.',
      'Externalisation des pièces lourdes dans FICHIER_DOCUMENT et des historiques annuels dans INSCRIPTION_ANNUELLE pour un suivi multi-années (2026-2027 → 2027-2028) sans redondance.',
    ],
    C.navy
  );

  // =========================================================================
  // PAGE 3 : MODÈLE LOGIQUE DE DONNÉES (MLD — PARTIE 1/2 : RELATIONS 1 À 6)
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '3. Modèle Logique de Données (MLD Relationnel — Partie 1/2)');

  y = 68;
  y = drawSection(doc, '4', 'Règles de Passage MCD → MLD Appliquées', y);

  y = drawBox(
    doc,
    38,
    y,
    contentW,
    'Transformation Merise vers le Modèle Relationnel',
    [
      'Toute entité devient une relation (table) conservant son identifiant en clé primaire (PK).',
      'Toute association de type 1:N (0,n / 1,n vers 0,1 / 1,1) disparaît et migre l’identifiant du côté « 1 » vers la table du côté « N » en tant que clé étrangère (préfixée #).',
      'L’association (0,1)—(0,1) GÉNÈRE entre DEMANDE_ADMISSION et ELEVE est matérialisée par la clé étrangère #matricule_attribue dans DEMANDE_ADMISSION (nullable tant que la demande est en attente).',
    ],
    C.emerald
  );
  y += 12;

  y = drawSection(doc, '5', 'Schéma Relationnel (Relations 1 à 6)', y);

  const mldPart1 = [
    {
      title: '1. UTILISATEURS',
      fk: 'PK : id · Clé candidate : email [UNIQUE]',
      schema:
        'UTILISATEURS(id, nom_complet, email, code_pin, pin_hash, role_utilisateur, telephone, est_actif, date_derniere_connexion, date_creation)',
    },
    {
      title: '2. COMPTES_PARENTS',
      fk: 'PK : id · Clé candidate : telephone_normalise [UNIQUE]',
      schema:
        'COMPTES_PARENTS(id, nom_complet, telephone, telephone_normalise, email, mot_de_passe_hash, est_actif, date_derniere_connexion, date_creation)',
    },
    {
      title: '3. REINITIALISATIONS_MDP',
      fk: 'PK : id · FK : #parent_id → COMPTES_PARENTS(id) ON DELETE CASCADE',
      schema:
        'REINITIALISATIONS_MDP(id, #parent_id, telephone_normalise, code_hash, generated_by, attempts, expires_at, used_at, created_at)',
    },
    {
      title: '4. TARIFS_SCOLARITE',
      fk: 'PK : id · Contrainte d’unicité : UNIQUE(annee_scolaire, niveau)',
      schema:
        'TARIFS_SCOLARITE(id, annee_scolaire, niveau, montant_scolarite, frais_inscription, frais_annexes, total_exigible, date_creation, updated_at)',
    },
    {
      title: '5. ELEVES',
      fk: 'PK : id · Clé candidate : matricule [UNIQUE] · FK logique : #parent_compte_id → COMPTES_PARENTS(id)',
      schema:
        'ELEVES(id, matricule, nom, prenom, sexe, date_naissance, classe, annee_scolaire, scolarite_totale, montant_paye, montant_don_total, #parent_compte_id, nom_parent, telephone_parent, email_parent, adresse_domicile, annee_origine, classe_precedente, statut_fin_annee, statut_reinscription, decision_bulletin, moyenne_annuelle, etablissement_origine, motif_venue, description_motif, bulletin_nom_fichier, extrait_naissance_nom_fichier, statut_inscription, date_inscription, date_creation, date_modification)',
    },
    {
      title: '6. DEMANDES_ADMISSION',
      fk: 'PK : id · FK : #matricule_attribue → ELEVES(matricule) ON DELETE SET NULL · #parent_compte_id → COMPTES_PARENTS(id)',
      schema:
        'DEMANDES_ADMISSION(id, date_demande, annee_scolaire, #parent_compte_id, nom_enfant, prenom_enfant, date_naissance, classe_demandee, nom_parent, telephone_parent, email_parent, adresse_domicile, est_nouvel_eleve, etablissement_origine, decision_bulletin, moyenne_annuelle, motif_venue, description_motif, bulletin_nom_fichier, bulletin_url, extrait_naissance_nom_fichier, extrait_naissance_url, montant_don, statut_admission, #matricule_attribue, observations_secretaire, motif_refus, date_traitement)',
    },
  ];

  for (const item of mldPart1) {
    y = drawMldCard(doc, 38, y, contentW, item.title, item.fk, item.schema) + 7;
  }

  // =========================================================================
  // PAGE 4 : MODÈLE LOGIQUE DE DONNÉES (MLD — PARTIE 2/2 : RELATIONS 7 À 11)
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '4. Modèle Logique de Données (MLD Relationnel — Partie 2/2)');

  y = 68;
  y = drawSection(doc, '6', 'Schéma Relationnel (Relations 7 à 11)', y);

  const mldPart2 = [
    {
      title: '7. INSCRIPTIONS_ANNUELLES',
      fk: 'PK : id · FK : #eleve_id → ELEVES(id) ON DELETE CASCADE · #valide_par_utilisateur_id → UTILISATEURS(id) ON DELETE SET NULL · UNIQUE(#eleve_id, annee_scolaire)',
      schema:
        'INSCRIPTIONS_ANNUELLES(id, #eleve_id, eleve_matricule, annee_scolaire, classe, scolarite_totale, montant_paye, statut_reinscription, date_validation, #valide_par_utilisateur_id)',
    },
    {
      title: '8. PAIEMENTS',
      fk: 'PK : id · Clé candidate : reference_quittance [UNIQUE] · FK : #eleve_id → ELEVES(id) ON DELETE CASCADE · #utilisateur_id → UTILISATEURS(id) ON DELETE SET NULL · #parent_compte_id → COMPTES_PARENTS(id)',
      schema:
        'PAIEMENTS(id, reference_quittance, annee_scolaire, #parent_compte_id, #eleve_id, eleve_matricule, nom_eleve, classe_eleve, montant_total, montant_scolarite, montant_don, mode_paiement, encaisse_par, statut_paiement, code_validation_otp, nom_payeur, telephone_payeur, #utilisateur_id, nom_agent, observations, date_paiement)',
    },
    {
      title: '9. FICHIERS_DOCUMENTS',
      fk: 'PK : id · FK logiques : #owner_parent_id → COMPTES_PARENTS(id) · #demande_id → DEMANDES_ADMISSION(id)',
      schema:
        'FICHIERS_DOCUMENTS(id, #owner_parent_id, #demande_id, doc_type, file_name, mime_type, size_bytes, content_data, created_at)',
    },
    {
      title: '10. JOURNAL_ACTIVITES',
      fk: 'PK : id (Journal immuable de traçabilité et d’audit sécurité)',
      schema:
        'JOURNAL_ACTIVITES(id, date_action, type_action, auteur, description, details, niveau_gravite)',
    },
    {
      title: '11. INSTRUCTIONS_IA',
      fk: 'PK : id (Base de connaissances dynamique éditée par le Secrétariat pour l’Assistant IA)',
      schema:
        'INSTRUCTIONS_IA(id, categorie, titre, contenu, auteur, est_actif, date_creation, date_modification)',
    },
  ];

  for (const item of mldPart2) {
    y = drawMldCard(doc, 38, y, contentW, item.title, item.fk, item.schema) + 8;
  }

  y += 4;
  y = drawSection(doc, '7', 'Contraintes d’Intégrité Référentielle & Domaines', y);

  drawBox(
    doc,
    38,
    y,
    contentW,
    'Politique ON DELETE & Contraintes CHECK en Base',
    [
      'Intégrité en cascade (ON DELETE CASCADE) : la suppression d’un parent supprime ses jetons OTP dans reinitialisations_mdp ; la suppression d’un élève supprime ses paiements et inscriptions_annuelles associés.',
      'Préservation d’historique (ON DELETE SET NULL) : si un agent (utilisateurs) ou un élève lié à une demande est retiré, les références #utilisateur_id, #valide_par_utilisateur_id et #matricule_attribue passent à NULL sans perte des archives comptables.',
      'Contraintes arithmétiques (CHECK) : montant_total > 0 sur les paiements ; montant_scolarite >= 0, frais_inscription >= 0 et frais_annexes >= 0 sur les tarifs.',
    ],
    C.blue,
    C.blueSoft,
    C.blueBorder
  );

  // =========================================================================
  // PAGE 5 : MODÈLE PHYSIQUE DE DONNÉES (MPD — ENUM & TABLES PARTIE 1/3)
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '5. Modèle Physique de Données (MPD — PostgreSQL 16) — Partie 1/3');

  y = 68;
  y = drawSection(doc, '8', 'Types Énumérés (ENUM) & Extensions PostgreSQL', y);

  y = drawBox(
    doc,
    38,
    y,
    contentW,
    '7 Types ENUM & 2 Extensions SQL Déployés',
    [
      'Extensions : pg_trgm (recherche floue tolérante sur noms/matricules), unaccent (recherche insensible aux accents).',
      "type_mode_paiement : ('ORANGE_MONEY', 'MOOV_MONEY', 'MTN_MONEY', 'LIGDICASH', 'ESPECES_GUICHET')",
      "type_statut_paiement : ('SUCCES', 'EN_COURS', 'ECHOUE', 'EN_ATTENTE_VERIFICATION') · type_canal_encaissement : ('PARENT_EN_LIGNE', 'SECRETAIRE_GUICHET')",
      "type_statut_admission : ('EN_ATTENTE', 'ACCEPTE', 'REFUSE') · type_decision_bulletin : ('PASSAGE', 'REDOUBLEMENT', 'NOUVEAU_CYCLE')",
      "type_statut_fin_annee : ('PASSANT', 'REDOUBLANT') · type_statut_reinscription : ('EN_ATTENTE_REINSCRIPTION', 'REINSCRIT', 'TRANSFERE', 'ABANDON')",
    ],
    C.blue,
    C.blueSoft,
    C.blueBorder
  );
  y += 10;

  y = drawSection(doc, '9', 'Spécification Physique des Tables (1/3)', y);

  y = drawMpdTable(doc, 38, y, contentW, 'utilisateurs', 'Agents & Direction', [
    ['id', 'SERIAL', 'PRIMARY KEY'],
    ['nom_complet', 'VARCHAR(150)', 'NOT NULL'],
    ['email', 'VARCHAR(150)', 'UNIQUE NOT NULL'],
    ['code_pin / pin_hash', 'VARCHAR(150) / TEXT', "code_pin DEFAULT '' · pin_hash scrypt"],
    ['role_utilisateur', 'VARCHAR(50)', "NOT NULL DEFAULT 'SECRETAIRE'"],
    ['telephone / est_actif', 'VARCHAR(50) / BOOLEAN', 'est_actif NOT NULL DEFAULT TRUE'],
    ['date_derniere_connexion / date_creation', 'TIMESTAMPTZ', 'DEFAULT CURRENT_TIMESTAMP'],
  ]);
  y += 8;

  y = drawMpdTable(doc, 38, y, contentW, 'comptes_parents', 'Comptes Familles Isolés', [
    ['id', 'VARCHAR(50)', 'PRIMARY KEY (PAR_...)'],
    ['nom_complet', 'VARCHAR(150)', 'NOT NULL'],
    ['telephone', 'VARCHAR(50)', 'NOT NULL'],
    ['telephone_normalise', 'VARCHAR(50)', 'UNIQUE NOT NULL · INDEX idx_parents_tel'],
    ['email', 'VARCHAR(150)', 'NULLABLE'],
    ['mot_de_passe_hash', 'TEXT', 'NOT NULL (hash scrypt salé)'],
    ['est_actif / dates', 'BOOLEAN / TIMESTAMPTZ', 'est_actif NOT NULL DEFAULT TRUE'],
  ]);
  y += 8;

  y = drawMpdTable(doc, 38, y, contentW, 'reinitialisations_mdp', 'Codes OTP Temporaires', [
    ['id', 'VARCHAR(64)', 'PRIMARY KEY'],
    ['parent_id', 'VARCHAR(50)', 'NOT NULL FK → comptes_parents(id) CASCADE'],
    ['telephone_normalise', 'VARCHAR(50)', 'NOT NULL · INDEX idx_reset_parent'],
    ['code_hash', 'TEXT', 'NOT NULL (code 6 chiffres haché)'],
    ['generated_by / attempts', 'VARCHAR(150) / INT', 'attempts DEFAULT 0 (max 5 essais)'],
    ['expires_at / used_at / created_at', 'TIMESTAMPTZ', 'expires_at NOT NULL (validité 15 min)'],
  ]);

  // =========================================================================
  // PAGE 6 : MODÈLE PHYSIQUE DE DONNÉES (MPD — TABLES PARTIE 2/3)
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '6. Modèle Physique de Données (MPD — PostgreSQL 16) — Partie 2/3');

  y = 68;
  y = drawSection(doc, '10', 'Spécification Physique des Tables (2/3)', y);

  y = drawMpdTable(doc, 38, y, contentW, 'tarifs_scolarite', 'Grille Tarifaire Officielle', [
    ['id', 'SERIAL', 'PRIMARY KEY'],
    ['annee_scolaire', 'VARCHAR(20)', 'NOT NULL · UNIQUE(annee_scolaire, niveau)'],
    ['niveau', 'VARCHAR(50)', 'NOT NULL (6ème → Tle, BEP, Bac Pro)'],
    ['montant_scolarite', 'NUMERIC(12,2)', 'NOT NULL CHECK (>= 0)'],
    ['frais_inscription / frais_annexes', 'NUMERIC(12,2)', 'NOT NULL DEFAULT 0.00 CHECK (>= 0)'],
    ['total_exigible', 'NUMERIC(12,2)', 'GENERATED ALWAYS AS (somme) STORED'],
  ]);
  y += 8;

  y = drawMpdTable(doc, 38, y, contentW, 'eleves', 'Registre des Élèves Inscrits', [
    ['id', 'VARCHAR(50)', 'PRIMARY KEY (STU_...)'],
    ['matricule', 'VARCHAR(50)', 'UNIQUE NOT NULL · INDEX idx_eleves_matricule'],
    ['nom / prenom / sexe / date_naissance', 'VARCHAR(100) / DATE', 'nom, prenom NOT NULL'],
    ['classe / annee_scolaire', 'VARCHAR(50) / VARCHAR(20)', "DEFAULT '2027-2028'"],
    ['scolarite_totale / montant_paye / don', 'NUMERIC(12,2)', 'NOT NULL DEFAULT 200000 / 0 / 0'],
    ['parent_compte_id', 'VARCHAR(50)', 'NULLABLE · INDEX idx_eleves_parent'],
    ['nom_parent / telephone_parent / email', 'VARCHAR(150) / VARCHAR(50)', 'nom & telephone NOT NULL'],
    ['statut_fin_annee / statut_reinscription', 'ENUMS', 'PASSANT/REDOUBLANT · REINSCRIT'],
    ['decision_bulletin / moyenne_annuelle', 'ENUM / NUMERIC(4,2)', 'Dossier pédagogique'],
    ['bulletin_nom_fichier / extrait_nom', 'VARCHAR(255)', 'Références pièces justificatives'],
  ]);
  y += 8;

  y = drawMpdTable(doc, 38, y, contentW, 'demandes_admission', 'Demandes de Place & Transfert', [
    ['id', 'VARCHAR(50)', 'PRIMARY KEY (ADM_...)'],
    ['date_demande / annee_scolaire', 'TIMESTAMPTZ / VARCHAR(20)', 'INDEX idx_demandes_date'],
    ['parent_compte_id', 'VARCHAR(50)', 'INDEX idx_demandes_parent'],
    ['nom_enfant / prenom_enfant / classe', 'VARCHAR(100) / VARCHAR(50)', 'NOT NULL'],
    ['nom_parent / telephone_parent / email', 'VARCHAR(150) / VARCHAR(50)', 'NOT NULL'],
    ['est_nouvel_eleve / etablissement_origine', 'BOOLEAN / VARCHAR(255)', 'DEFAULT TRUE'],
    ['decision_bulletin / moyenne / motif', 'ENUM / NUMERIC / TEXT', 'description_motif NOT NULL'],
    ['bulletin_url / extrait_naissance_url', 'TEXT', 'Liens /api/documents?id=...'],
    ['statut_admission', 'type_statut_admission', "DEFAULT 'EN_ATTENTE' · idx_demandes_statut"],
    ['matricule_attribue / motif_refus', 'VARCHAR(50) / TEXT', 'FK → eleves(matricule) ON DELETE SET NULL'],
  ]);

  // =========================================================================
  // PAGE 7 : MODÈLE PHYSIQUE DE DONNÉES (MPD — TABLES PARTIE 3/3 & INDEX)
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '7. Modèle Physique de Données (MPD — PostgreSQL 16) — Partie 3/3');

  y = 68;
  y = drawSection(doc, '11', 'Spécification Physique des Tables (3/3) & Indexation', y);

  y = drawMpdTable(doc, 38, y, contentW, 'paiements', 'Transactions & Quittances', [
    ['id', 'VARCHAR(50)', 'PRIMARY KEY (PAY_...)'],
    ['reference_quittance', 'VARCHAR(100)', 'UNIQUE NOT NULL'],
    ['parent_compte_id', 'VARCHAR(50)', 'INDEX idx_paiements_parent'],
    ['eleve_id / eleve_matricule', 'VARCHAR(50)', 'FK → eleves(id) CASCADE · idx_paiements_eleve_id'],
    ['montant_total / scolarite / don', 'NUMERIC(12,2)', 'montant_total CHECK (> 0)'],
    ['mode_paiement / encaisse_par', 'ENUMS', 'ORANGE/MOOV/MTN/LIGDI/ESPECES'],
    ['statut_paiement / code_validation_otp', 'ENUM / VARCHAR(20)', "DEFAULT 'SUCCES'"],
    ['utilisateur_id / nom_agent / date_paiement', 'INT / VARCHAR / TIMESTAMPTZ', 'FK → utilisateurs(id) SET NULL · idx_paiements_date'],
  ]);
  y += 10;

  const leftMpd = drawMpdTable(doc, 38, y, halfW, 'inscriptions_annuelles', 'Suivi Annuel', [
    ['id', 'SERIAL', 'PRIMARY KEY'],
    ['eleve_id', 'VARCHAR(50)', 'FK → eleves(id) CASCADE'],
    ['annee_scolaire', 'VARCHAR(20)', 'UNIQUE(eleve_id, annee_scolaire)'],
    ['classe / scolarite / paye', 'VARCHAR / NUMERIC', 'NOT NULL'],
    ['valide_par_utilisateur_id', 'INT', 'FK → utilisateurs(id) SET NULL'],
  ]);

  const rightMpd = drawMpdTable(doc, 38 + halfW + 12, y, halfW, 'fichiers_documents', 'Stockage Binaire', [
    ['id', 'VARCHAR(64)', 'PRIMARY KEY'],
    ['owner_parent_id', 'VARCHAR(50)', 'INDEX idx_docs_owner'],
    ['demande_id / doc_type', 'VARCHAR(50/30)', 'INDEX idx_docs_demande'],
    ['file_name / mime_type', 'VARCHAR', 'PDF, JPG, PNG, WEBP'],
    ['size_bytes / content_data', 'INT / BYTEA', 'Binaire ≤ 3,5 Mo'],
  ]);

  y = Math.max(leftMpd, rightMpd) + 10;

  const leftAudit = drawMpdTable(doc, 38, y, halfW, 'journal_activites', 'Audit Sécurité', [
    ['id / date_action', 'VARCHAR / TS', 'PK · idx_journal_date DESC'],
    ['type_action / auteur', 'VARCHAR', 'NOT NULL'],
    ['description / details', 'TEXT / JSONB', 'Traçabilité complète'],
    ['niveau_gravite', 'VARCHAR(20)', 'INFO | AVERTISSEMENT | CRITIQUE'],
  ]);

  const rightIa = drawMpdTable(doc, 38 + halfW + 12, y, halfW, 'instructions_ia', 'Consignes Assistant IA', [
    ['id / categorie', 'VARCHAR', 'PK · TARIF/PROGRAMME/INFO'],
    ['titre / contenu', 'VARCHAR / TEXT', 'NOT NULL'],
    ['auteur / est_actif', 'VARCHAR / BOOL', 'INDEX idx_ia_actif'],
    ['date_creation / modif', 'TIMESTAMPTZ', 'DEFAULT CURRENT_TIMESTAMP'],
  ]);

  y = Math.max(leftAudit, rightIa) + 12;

  drawBox(
    doc,
    38,
    y,
    contentW,
    'Stratégie d’Indexation B-Tree (14 Index Déployés)',
    [
      'Accès famille & sécurité : idx_parents_tel (telephone_normalise), idx_reset_parent (parent_id, created_at DESC), idx_docs_owner (owner_parent_id), idx_docs_demande (demande_id).',
      'Requêtes métier & admissions : idx_eleves_matricule, idx_eleves_parent, idx_demandes_statut, idx_demandes_date, idx_demandes_parent.',
      'Recouvrement, audit & IA : idx_paiements_eleve_id, idx_paiements_date, idx_paiements_parent, idx_journal_date DESC, idx_ia_actif.',
    ],
    C.emerald
  );

  // =========================================================================
  // PAGE 8 : DICTIONNAIRE DES DONNÉES & ANALYSE FONCTIONNELLE
  // =========================================================================
  doc.addPage();
  drawHeader(doc, '8. Dictionnaire des Données Clés, Sécurité & Analyse Fonctionnelle');

  y = 68;
  y = drawSection(doc, '12', 'Dictionnaire des Données Critiques', y);

  y = drawMpdTable(doc, 38, y, contentW, 'Dictionnaire Synthétique des Attributs Clés', 'Formats, Domaines & Règles', [
    ['matricule', 'AN(12)', 'Format EDU-27-XXXX · Identifiant scolaire officiel unique attribué à l’élève'],
    ['reference_quittance', 'AN(25)', 'Format REC-YYYY-[OM|MV|MTN|LGD|ESP]-XXXXXX · Numéro unique de reçu'],
    ['telephone_normalise', 'N(8..15)', 'Chiffres uniquement sans indicatif pays (226) · Clé d’unicité des parents'],
    ['mot_de_passe_hash / pin_hash', 'AN(165)', 'Empreinte cryptographique scrypt (sel 16 octets + clé dérivée 64 octets)'],
    ['total_exigible', 'Num(12,2)', 'Colonne calculée : montant_scolarite + frais_inscription + frais_annexes'],
    ['content_data', 'Binaire BYTEA', 'Contenu binaire brut des bulletins/extraits vérifié par signature magique'],
    ['qr_signature (calculée)', 'Hex(16)', 'HMAC-SHA256(reference|matricule|montant_total) · Anti-falsification quittance'],
    ['statut_admission', 'Énuméré', 'EN_ATTENTE → ACCEPTE (crée élève) | REFUSE (motif_refus transmis)'],
    ['statut_paiement', 'Énuméré', 'EN_ATTENTE_VERIFICATION (en ligne) | SUCCES (validé/guichet) | ECHOUE'],
    ['details (journal)', 'JSONB', 'Métadonnées structurées de l’action (matricule, montant, parentId, etc.)'],
  ]);
  y += 12;

  y = drawSection(doc, '13', 'Analyse Fonctionnelle & Traitements de Bout en Bout', y);

  const f1 = drawBox(
    doc,
    38,
    y,
    halfW,
    'Flux 1 — Pré-inscription & Traitement Secrétariat',
    [
      '1. Authentification du parent (POST /api/auth → jeton Bearer HMAC 12h).',
      '2. Téléversement sécurisé des pièces justificatives (POST /api/documents → BYTEA en base).',
      '3. Enregistrement du dossier dans demandes_admission avec statut EN_ATTENTE.',
      '4. Instruction par le secrétariat : lecture sécurisée des PDF/images, puis validation (création dans eleves + inscriptions_annuelles) ou refus motivé.',
      '5. Notification immédiate dans la messagerie privée du parent (filtrée par parent_compte_id).',
    ],
    C.emerald
  );

  const f2 = drawBox(
    doc,
    38 + halfW + 12,
    y,
    halfW,
    'Flux 2 — Paiement, Quittance QR & Pilotage D3.js',
    [
      '1. Paiement en ligne OTP (Mobile Money → statut EN_ATTENTE_VERIFICATION) ou au comptoir (Guichet Espèces / Inscription guichet → statut SUCCES immédiat).',
      '2. Validation Mobile Money par le secrétariat : passage à SUCCES, incrémentation transactionnelle de eleves.montant_paye et journalisation.',
      '3. Édition de la quittance officielle avec QR code vérifiable publiquement (GET /api/db?action=verify_receipt).',
      '4. Mise à jour en temps réel des graphiques D3.js (taux de recouvrement par classe, jauge globale, courbe cumulée et répartition par mode).',
    ],
    C.navy
  );

  y = Math.max(f1, f2) + 12;

  drawBox(
    doc,
    38,
    y,
    contentW,
    'Bilan Architectural pour Soutenance Académique',
    [
      'Intégrité des données : utilisation de transactions SQL (BEGIN / COMMIT / ROLLBACK) sur les réinscriptions, vérifications de mot de passe et réinitialisations, plus requêtes 100 % paramétrées contre les injections SQL.',
      'Performance & Disponibilité : 14 index ciblés sur les clés étrangères, dates et numéros de téléphone, couplés à un mécanisme de file d’attente hors-ligne (outbox) côté client avec synchronisation automatique toutes les 6 secondes.',
    ],
    C.blue,
    C.blueSoft,
    C.blueBorder
  );

  drawFooters(doc);
  doc.end();

  await new Promise<void>((resolve, reject) => {
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  console.log('MERISE_PDF_GENERATED:', OUTPUT_PATH, fs.statSync(OUTPUT_PATH).size, 'bytes');
}

void generatePdf();
