import type { EleveRecord } from './supabase';

export interface FedaPayTransaction {
  id: number | string;
  reference?: string;
  amount?: number;
  status?: string;
}

export interface FedaPayCompletePayload {
  reason: string;
  transaction: FedaPayTransaction;
}

interface FedaPayInitOptions {
  public_key: string;
  transaction: {
    amount: number;
    description: string;
    custom_metadata?: Record<string, string | number>;
  };
  currency: {
    iso: 'XOF';
  };
  customer: {
    firstname: string;
    phone_number: {
      number: string;
      country: 'bf';
    };
  };
  onComplete?: (payload: FedaPayCompletePayload) => void | Promise<void>;
}

interface FedaPayWidgetInstance {
  open: () => void;
}

interface FedaPayGlobal {
  CHECKOUT_COMPLETED: string;
  DIALOG_DISMISSED: string;
  init: (options: FedaPayInitOptions) => FedaPayWidgetInstance;
}

declare global {
  interface Window {
    FedaPay?: FedaPayGlobal;
  }
}

export const fedapayPublicKey =
  (import.meta.env.VITE_FEDAPAY_PUBLIC_KEY as string | undefined)?.trim() || '';

export const isFedapayConfigured = Boolean(fedapayPublicKey);

if (!isFedapayConfigured) {
  console.warn(
    '[FedaPay] Configuration manquante : veuillez définir VITE_FEDAPAY_PUBLIC_KEY dans votre fichier .env (ou dans les variables d’environnement Vercel).'
  );
}

/**
 * Formate le numéro de téléphone pour FedaPay (Burkina Faso : 8 chiffres locaux).
 */
export function normalizePhoneForFedaPay(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('226') && digits.length === 11) {
    return digits.slice(3);
  }
  return digits;
}

export function launchFedaPayCheckout(params: {
  eleve: EleveRecord;
  montantSaisi: number;
  montantExige?: number;
  tarifOfficielClasse?: number;
  onComplete: (result: { completed: boolean; transaction?: FedaPayTransaction }) => void | Promise<void>;
  onError: (message: string) => void;
}): void {
  if (!isFedapayConfigured) {
    params.onError(
      'Clé publique FedaPay manquante. Ajoutez VITE_FEDAPAY_PUBLIC_KEY dans les variables d’environnement Vercel.'
    );
    return;
  }

  if (typeof window === 'undefined' || !window.FedaPay || typeof window.FedaPay.init !== 'function') {
    params.onError(
      'Le module de paiement FedaPay (checkout.js) n’est pas encore chargé. Vérifiez votre connexion Internet et réessayez.'
    );
    return;
  }

  const montant = Math.round(Number(params.montantSaisi));
  const tarifTotal =
    params.tarifOfficielClasse !== undefined && params.tarifOfficielClasse > 0
      ? Math.round(params.tarifOfficielClasse)
      : Math.round(params.eleve.scolarite_totale);
  const resteAPayer =
    params.montantExige !== undefined
      ? Math.max(0, Math.round(params.montantExige))
      : Math.max(0, tarifTotal - params.eleve.montant_deja_paye);

  if (!Number.isFinite(montant) || montant <= 0) {
    params.onError('Veuillez saisir un montant strictement supérieur à 0 FCFA.');
    return;
  }

  if (montant < resteAPayer) {
    if (params.eleve.montant_deja_paye > 0) {
      params.onError(
        `Montant insuffisant : le reste à payer officiel pour la classe de ${params.eleve.classe} est de ${resteAPayer.toLocaleString('fr-FR')} FCFA (tarif annuel : ${tarifTotal.toLocaleString('fr-FR')} FCFA).`
      );
    } else {
      params.onError(
        `Montant insuffisant : le tarif officiel fixé pour la classe de ${params.eleve.classe} est de ${tarifTotal.toLocaleString('fr-FR')} FCFA.`
      );
    }
    return;
  }

  if (montant > resteAPayer) {
    params.onError(
      `Le montant saisi (${montant.toLocaleString('fr-FR')} FCFA) dépasse le montant exigible pour la classe de ${params.eleve.classe} (${resteAPayer.toLocaleString('fr-FR')} FCFA).`
    );
    return;
  }

  try {
    const widget = window.FedaPay.init({
      public_key: fedapayPublicKey,
      transaction: {
        amount: montant,
        description: `Paiement scolarite - ${params.eleve.nom_complet} (${params.eleve.matricule})`,
        custom_metadata: {
          eleve_id: params.eleve.id,
          matricule: params.eleve.matricule,
          montant,
        },
      },
      currency: { iso: 'XOF' },
      customer: {
        firstname: params.eleve.nom_complet,
        phone_number: {
          number: normalizePhoneForFedaPay(params.eleve.telephone_parent),
          country: 'bf',
        },
      },
      onComplete: ({ reason, transaction }) => {
        if (window.FedaPay && reason === window.FedaPay.CHECKOUT_COMPLETED) {
          void params.onComplete({ completed: true, transaction });
        } else {
          void params.onComplete({ completed: false, transaction });
        }
      },
    });

    if (widget && typeof widget.open === 'function') {
      widget.open();
    } else {
      params.onError('Impossible d’ouvrir la fenêtre de paiement FedaPay.');
    }
  } catch (err) {
    params.onError(
      err instanceof Error
        ? `Erreur FedaPay : ${err.message}`
        : 'Impossible d’initialiser le widget FedaPay.'
    );
  }
}
