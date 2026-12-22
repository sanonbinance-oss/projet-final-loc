import { Student, AdmissionRequest, Payment, TuitionTariff, AuditLog, PaymentStatus } from '../types';

export const Mappers = {
  // --- ÉLÈVES ---
  eleveFromSupabase(row: any): Student {
    const fullName = String(row.nom_complet || '').trim();
    const fallbackParts = fullName ? fullName.split(/\s+/) : [];
    const fallbackNom = fallbackParts[0] || '';
    const fallbackPrenom = fallbackParts.slice(1).join(' ');

    return {
      id: row.id,
      matricule: row.matricule,
      nom: row.nom || fallbackNom,
      prenom: row.prenom || fallbackPrenom,
      dateNaissance: row.date_naissance || '',
      classe: row.classe || '',
      anneeScolaire: row.annee_scolaire || '2027-2028',
      scolariteTotale: Number(row.scolarite_totale) || 0,
      montantPaye: Number(row.montant_deja_paye ?? row.montant_paye) || 0,
      parentCompteId: row.parent_compte_id || undefined,
      nomParent: row.nom_parent || '',
      telephoneParent: row.telephone_parent || '',
      emailParent: row.email_parent || undefined,
      adresse: row.adresse_domicile || undefined,
      dateInscription: row.date_inscription || new Date().toISOString().split('T')[0],
      statut: row.statut_inscription === 'radie' ? 'radie' : 'inscrit',
      etablissementOrigine: row.etablissement_origine || undefined,
      decisionBulletin: row.decision_bulletin || undefined,
      moyenneAnnuelle:
        row.moyenne_annuelle !== null && row.moyenne_annuelle !== undefined
          ? Number(row.moyenne_annuelle)
          : undefined,
      motifVenue: row.motif_venue || undefined,
      descriptionVenue: row.description_motif || undefined,
      bulletinNomFichier: row.bulletin_nom_fichier || undefined,
      extraitNaissanceNomFichier: row.extrait_naissance_nom_fichier || undefined,
      montantDonTotal: Number(row.montant_don_total) || 0,
      anneeOrigine: row.annee_origine || undefined,
      classePrecedente: row.classe_precedente || undefined,
      statutFinAnnee: row.statut_fin_annee || undefined,
      statutReinscription: row.statut_reinscription || 'REINSCRIT',
    };
  },

  eleveToSupabase(s: Student): Record<string, unknown> {
    const nomComplet = `${s.nom || ''} ${s.prenom || ''}`.trim() || s.matricule;
    return {
      id: s.id,
      matricule: s.matricule,
      nom_complet: nomComplet,
      nom: s.nom,
      prenom: s.prenom,
      date_naissance: s.dateNaissance || null,
      classe: s.classe,
      annee_scolaire: s.anneeScolaire || '2027-2028',
      scolarite_totale: Math.max(0, Math.round(Number(s.scolariteTotale) || 0)),
      montant_deja_paye: Math.max(0, Math.round(Number(s.montantPaye) || 0)),
      montant_don_total: Math.max(0, Math.round(Number(s.montantDonTotal) || 0)),
      parent_compte_id: s.parentCompteId || null,
      nom_parent: s.nomParent,
      telephone_parent: s.telephoneParent,
      email_parent: s.emailParent || null,
      adresse_domicile: s.adresse || null,
      annee_origine: s.anneeOrigine || null,
      classe_precedente: s.classePrecedente || null,
      statut_fin_annee: s.statutFinAnnee || null,
      statut_reinscription: s.statutReinscription || 'REINSCRIT',
      decision_bulletin: s.decisionBulletin || 'PASSAGE',
      moyenne_annuelle: s.moyenneAnnuelle !== undefined ? s.moyenneAnnuelle : null,
      etablissement_origine: s.etablissementOrigine || null,
      motif_venue: s.motifVenue || null,
      description_motif: s.descriptionVenue || null,
      bulletin_nom_fichier: s.bulletinNomFichier || null,
      extrait_naissance_nom_fichier: s.extraitNaissanceNomFichier || null,
      statut_inscription: s.statut || 'inscrit',
      date_inscription: s.dateInscription || new Date().toISOString().split('T')[0],
      date_modification: new Date().toISOString(),
    };
  },

  // --- DEMANDES D'ADMISSION ---
  demandeFromSupabase(row: any): AdmissionRequest {
    const rawObs: string = row.observations_secretaire || '';
    const imgMatch = rawObs.match(/\[BULLETIN_IMG\]([\s\S]*?)\[\/BULLETIN_IMG\]/);
    const extractedBulletinUrl = row.bulletin_url || (imgMatch ? imgMatch[1] : undefined);
    const cleanedNotes = rawObs.replace(/\[BULLETIN_IMG\][\s\S]*?\[\/BULLETIN_IMG\]\s*/g, '').trim();

    return {
      id: row.id,
      dateDemande: row.date_demande || new Date().toISOString(),
      anneeScolaire: row.annee_scolaire || '2027-2028',
      parentCompteId: row.parent_compte_id || undefined,
      nomEnfant: row.nom_enfant || '',
      prenomEnfant: row.prenom_enfant || '',
      dateNaissance: row.date_naissance || '',
      classeDemandee: row.classe_demandee || '',
      nomParent: row.nom_parent || '',
      telephoneParent: row.telephone_parent || '',
      emailParent: row.email_parent || undefined,
      adresse: row.adresse_domicile || '',
      statut:
        row.statut_admission === 'ACCEPTE'
          ? 'accepte'
          : row.statut_admission === 'REFUSE'
          ? 'refuse'
          : 'en_attente',
      matriculeAttribue: row.matricule_attribue || undefined,
      motifRefus: row.motif_refus || undefined,
      dateTraitement: row.date_traitement || undefined,
      eleveId: row.eleve_id || undefined,
      typeDemande:
        row.type_demande === 'ANCIEN_ELEVE' || row.est_nouvel_eleve === false
          ? 'ANCIEN_ELEVE'
          : 'NOUVEAU',
      classeAnterieure: row.classe_anterieure || undefined,
      estNouveauTransfert: row.est_nouvel_eleve ?? true,
      etablissementOrigine: row.etablissement_origine || undefined,
      decisionBulletin: row.decision_bulletin || 'PASSAGE',
      moyenneAnnuelle:
        row.moyenne_annuelle !== null && row.moyenne_annuelle !== undefined
          ? Number(row.moyenne_annuelle)
          : undefined,
      motifVenue: row.motif_venue || 'DEMENAGEMENT',
      descriptionVenue: row.description_motif || '',
      bulletinNomFichier: row.bulletin_nom_fichier || undefined,
      bulletinUrl: extractedBulletinUrl || undefined,
      extraitNaissanceNomFichier: row.extrait_naissance_nom_fichier || undefined,
      extraitNaissanceUrl: row.extrait_naissance_url || undefined,
      montantDon: Number(row.montant_don) || 0,
      notes: cleanedNotes || undefined,
    };
  },

  demandeToSupabase(d: AdmissionRequest): Record<string, unknown> {
    const statutUpper =
      d.statut === 'accepte'
        ? 'ACCEPTE'
        : d.statut === 'refuse'
        ? 'REFUSE'
        : 'EN_ATTENTE';

    return {
      id: d.id,
      date_demande: d.dateDemande || new Date().toISOString(),
      annee_scolaire: d.anneeScolaire || '2027-2028',
      parent_compte_id: d.parentCompteId || null,
      nom_enfant: d.nomEnfant,
      prenom_enfant: d.prenomEnfant,
      date_naissance: d.dateNaissance || null,
      classe_demandee: d.classeDemandee,
      nom_parent: d.nomParent,
      telephone_parent: d.telephoneParent,
      email_parent: d.emailParent || null,
      adresse_domicile: d.adresse || null,
      eleve_id: d.eleveId || null,
      type_demande: d.typeDemande || (d.estNouveauTransfert ? 'NOUVEAU' : 'ANCIEN_ELEVE'),
      classe_anterieure: d.classeAnterieure || null,
      est_nouvel_eleve: d.typeDemande === 'ANCIEN_ELEVE' ? false : d.estNouveauTransfert ?? true,
      etablissement_origine: d.etablissementOrigine || null,
      decision_bulletin: d.decisionBulletin || 'PASSAGE',
      moyenne_annuelle: d.moyenneAnnuelle !== undefined ? d.moyenneAnnuelle : null,
      motif_venue: d.motifVenue || 'DEMENAGEMENT',
      description_motif: d.descriptionVenue || "Demande d'inscription en ligne",
      bulletin_nom_fichier: d.bulletinNomFichier || null,
      bulletin_url: d.bulletinUrl || null,
      extrait_naissance_nom_fichier: d.extraitNaissanceNomFichier || null,
      extrait_naissance_url: d.extraitNaissanceUrl || null,
      montant_don: d.montantDon || 0,
      statut_admission: statutUpper,
      matricule_attribue: d.matriculeAttribue || null,
      motif_refus: d.motifRefus || null,
      observations_secretaire: d.notes || null,
      date_traitement: d.dateTraitement || null,
    };
  },

  // --- PAIEMENTS ---
  paiementFromSupabase(row: any): Payment {
    const rawObs: string = row.observations || '';
    const hasPendingMarker = rawObs.includes('[EN_ATTENTE_VERIFICATION]');
    const rawStatut = row.statut_paiement || (String(row.statut || '').toLowerCase() === 'approved' ? 'SUCCES' : '');
    let mappedStatut: PaymentStatus = (rawStatut as PaymentStatus) || 'SUCCES';
    if (mappedStatut === 'EN_COURS' && hasPendingMarker) {
      mappedStatut = 'EN_ATTENTE_VERIFICATION';
    }

    const cleanedObs = rawObs.replace(/\[EN_ATTENTE_VERIFICATION\]\s*/g, '').trim();
    let motifRejet: string | undefined;
    if (mappedStatut === 'ECHOUE' && cleanedObs) {
      const m = cleanedObs.match(/Motif\s*:\s*(.+)$/i);
      motifRejet = m ? m[1].trim() : cleanedObs;
    }

    const montantVal = Number(row.montant_total ?? row.montant) || 0;
    const refVal = row.reference_quittance || row.reference_fedapay || row.id;

    return {
      id: row.id,
      reference: String(refVal),
      parentCompteId: row.parent_compte_id || undefined,
      studentId: row.eleve_id,
      studentMatricule: row.eleve_matricule || '',
      studentNom: row.nom_eleve || '',
      studentClasse: row.classe_eleve || '',
      anneeScolaire: row.annee_scolaire || '2027-2028',
      montant: montantVal,
      montantScolarite: Number(row.montant_scolarite ?? montantVal) || 0,
      montantDon: Number(row.montant_don) || 0,
      mode: row.mode_paiement || 'ESPECES_GUICHET',
      encaissePar: row.encaisse_par || 'PARENT_EN_LIGNE',
      statut: mappedStatut,
      codeOtp: row.code_validation_otp || undefined,
      qrSignature: row.qr_signature || undefined,
      motifRejetPaiement: motifRejet,
      nomPayeur: row.nom_payeur || '',
      telephonePayeur: row.telephone_payeur || undefined,
      agentNom: row.nom_agent || undefined,
      date: row.date_paiement || row.created_at || new Date().toISOString(),
      notes: cleanedObs || undefined,
    };
  },

  paiementToSupabase(p: Payment): Record<string, unknown> {
    const isApproved = (p.statut || 'SUCCES') === 'SUCCES';
    return {
      id: p.id,
      eleve_id: p.studentId,
      montant: Math.max(0, Math.round(Number(p.montant) || 0)),
      reference_fedapay: p.reference,
      reference_quittance: p.reference,
      statut: isApproved ? 'approved' : 'pending',
      annee_scolaire: p.anneeScolaire || '2027-2028',
      parent_compte_id: p.parentCompteId || null,
      eleve_matricule: p.studentMatricule,
      nom_eleve: p.studentNom,
      classe_eleve: p.studentClasse,
      montant_scolarite: Math.max(0, Math.round(Number(p.montantScolarite) || 0)),
      montant_don: Math.max(0, Math.round(Number(p.montantDon) || 0)),
      mode_paiement: p.mode,
      encaisse_par: p.encaissePar,
      statut_paiement: p.statut || 'SUCCES',
      code_validation_otp: p.codeOtp || null,
      nom_payeur: p.nomPayeur,
      telephone_payeur: p.telephonePayeur || null,
      nom_agent: p.agentNom || null,
      observations: p.notes || null,
      created_at: p.date || new Date().toISOString(),
    };
  },

  // --- TARIFS ---
  tarifFromSupabase(row: any): TuitionTariff {
    const montant = Number(row.montant_scolarite) || 0;
    const fraisInsc = Number(row.frais_inscription) || 0;
    const fraisAnnexes = Number(row.frais_annexes) || 0;
    return {
      id: 'TARIF_' + row.niveau.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase(),
      anneeScolaire: row.annee_scolaire,
      niveau: row.niveau,
      montantScolarite: montant,
      fraisInscription: fraisInsc,
      fraisAnnexes: fraisAnnexes,
      totalExigible: Number(row.total_exigible) || montant + fraisInsc + fraisAnnexes,
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  },

  // --- JOURNAL D'AUDIT / ACTIVITÉS ---
  auditLogFromSupabase(row: any): AuditLog {
    return {
      id: String(row.id),
      dateAction: row.date_action || new Date().toISOString(),
      typeAction: row.type_action,
      auteur: row.auteur || 'Secrétaire Principale',
      description: row.description,
      details: row.details || undefined,
      niveauGravite: row.niveau_gravite || 'INFO',
    };
  },

  auditLogToSupabase(log: AuditLog): Record<string, unknown> {
    return {
      id: log.id,
      date_action: log.dateAction,
      type_action: log.typeAction,
      auteur: log.auteur,
      description: log.description,
      details: log.details || {},
      niveau_gravite: log.niveauGravite || 'INFO',
    };
  },
};
