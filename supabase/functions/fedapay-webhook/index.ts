// ============================================================================
// SUPABASE EDGE FUNCTION : WEBHOOK FEDAPAY (PRODUCTION)
// Fichier : supabase/functions/fedapay-webhook/index.ts
//
// Secrets Supabase requis (Dashboard > Edge Functions > Secrets) :
//   - FEDAPAY_SECRET_KEY      (sk_sandbox_... ou sk_live_...)
//   - FEDAPAY_WEBHOOK_SECRET  (wh_sandbox_... ou wh_live_... depuis FedaPay > Webhooks)
//   (SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont injectés automatiquement)
//
// Déploiement (CLI Supabase gratuite) :
//   supabase functions deploy fedapay-webhook --no-verify-jwt
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const TOLERANCE_SECONDS = 300; // Fenêtre anti-rejeu de 5 minutes
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function timingSafeEqualHex(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a.toLowerCase());
  const bb = enc.encode(b.toLowerCase());
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function verifyFedaPaySignature(
  rawBody: string,
  sigHeader: string | null,
  webhookSecret: string
): Promise<boolean> {
  if (!sigHeader || !webhookSecret) return false;

  const parts = sigHeader.split(',');
  let timestamp: string | null = null;
  const signatures: string[] = [];

  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();
    if (key === 't') timestamp = value;
    if (key === 'v1' && value) signatures.push(value);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return false;
  }

  const eventTs = parseInt(timestamp, 10);
  const nowTs = Math.floor(Date.now() / 1000);
  if (Math.abs(nowTs - eventTs) > TOLERANCE_SECONDS) {
    console.error('[fedapay-webhook] Horodatage hors fenêtre de tolérance.');
    return false;
  }

  const signedPayload = `${timestamp}.${rawBody}`;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const macBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(signedPayload));
  const computedHex = Array.from(new Uint8Array(macBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return signatures.some((sig) => timingSafeEqualHex(computedHex, sig));
}

function getFedaPayApiBase(secretKey: string): string {
  return secretKey.startsWith('sk_sandbox_')
    ? 'https://sandbox-api.fedapay.com/v1'
    : 'https://api.fedapay.com/v1';
}

interface RemoteFedaPayTransaction {
  id: number | string;
  reference?: string;
  amount?: number;
  status?: string;
  description?: string;
  custom_metadata?: Record<string, unknown> | null;
  customer?: {
    firstname?: string;
    lastname?: string;
    phone_number?: { number?: string };
  } | null;
}

async function fetchTransactionFromFedaPay(
  transactionId: string,
  secretKey: string
): Promise<RemoteFedaPayTransaction | null> {
  const baseUrl = getFedaPayApiBase(secretKey);
  const url = `${baseUrl}/transactions/${encodeURIComponent(transactionId)}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    console.error(`[fedapay-webhook] Vérification API FedaPay HTTP ${response.status}`);
    return null;
  }

  const payload = await response.json();
  const tx = payload?.['v1/transaction'] ?? payload?.transaction ?? payload;
  if (!tx || typeof tx !== 'object') return null;
  return tx as RemoteFedaPayTransaction;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Méthode non autorisée.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const fedapaySecretKey = (Deno.env.get('FEDAPAY_SECRET_KEY') ?? '').trim();
  const webhookSecret = (Deno.env.get('FEDAPAY_WEBHOOK_SECRET') ?? '').trim();

  if (!supabaseUrl || !serviceRoleKey || !fedapaySecretKey || !webhookSecret) {
    console.error('[fedapay-webhook] Secrets serveur manquants.');
    return jsonResponse(
      { ok: false, error: 'Configuration serveur incomplète.' },
      500
    );
  }

  // 1. Lire le corps brut avant tout JSON.parse pour vérifier la signature HMAC
  const rawBody = await req.text();
  const signatureHeader =
    req.headers.get('X-FEDAPAY-SIGNATURE') ?? req.headers.get('x-fedapay-signature');

  const isValidSignature = await verifyFedaPaySignature(
    rawBody,
    signatureHeader,
    webhookSecret
  );

  if (!isValidSignature) {
    return jsonResponse({ ok: false, error: 'Signature webhook invalide.' }, 401);
  }

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400);
  }

  const eventName = String(event.name ?? '').toLowerCase();
  const entity = (event.entity ?? event.data ?? {}) as Record<string, unknown>;
  const rawTxId = entity.id ?? (event as Record<string, unknown>).transaction_id;

  // Ignorer proprement les événements hors approbation
  if (eventName && eventName !== 'transaction.approved') {
    return jsonResponse({ ok: true, ignored: true, event: eventName }, 200);
  }

  const transactionId = String(rawTxId ?? '').trim();
  if (!transactionId || !/^[a-zA-Z0-9_-]{1,64}$/.test(transactionId)) {
    return jsonResponse({ ok: false, error: 'Identifiant de transaction invalide.' }, 400);
  }

  // 2. Re-vérifier le statut et le montant officiels directement auprès de l'API FedaPay
  const verifiedTx = await fetchTransactionFromFedaPay(transactionId, fedapaySecretKey);
  if (!verifiedTx) {
    return jsonResponse(
      { ok: false, error: 'Impossible de vérifier la transaction auprès de FedaPay.' },
      502
    );
  }

  if (String(verifiedTx.status ?? '').toLowerCase() !== 'approved') {
    return jsonResponse(
      {
        ok: true,
        ignored: true,
        reason: `Statut non approuvé : ${String(verifiedTx.status ?? 'inconnu')}`,
      },
      200
    );
  }

  const montant = Math.round(Number(verifiedTx.amount));
  if (!Number.isFinite(montant) || montant <= 0) {
    return jsonResponse({ ok: false, error: 'Montant FedaPay invalide.' }, 400);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 3. Identifier l'élève via custom_metadata (UUID ou matricule)
  const metadata = verifiedTx.custom_metadata ?? {};
  let eleveId = typeof metadata.eleve_id === 'string' ? metadata.eleve_id.trim() : '';

  if (!UUID_RE.test(eleveId)) {
    const matriculeMeta =
      typeof metadata.matricule === 'string' ? metadata.matricule.trim().toUpperCase() : '';
    const descMatch = String(verifiedTx.description ?? '').match(/\(([A-Z0-9-]+)\)/i);
    const candidateMatricule = matriculeMeta || (descMatch ? descMatch[1].toUpperCase() : '');

    if (!candidateMatricule) {
      return jsonResponse(
        { ok: false, error: 'Métadonnée élève absente sur la transaction FedaPay.' },
        422
      );
    }

    const { data: eleveRow, error: eleveErr } = await supabaseAdmin
      .from('eleves')
      .select('id')
      .eq('matricule', candidateMatricule)
      .maybeSingle();

    if (eleveErr || !eleveRow?.id) {
      return jsonResponse({ ok: false, error: 'Élève introuvable pour ce matricule.' }, 404);
    }
    eleveId = String(eleveRow.id);
  }

  // 4. Enregistrement atomique & idempotent via la RPC PostgreSQL réservée à service_role
  const nomPayeur = [verifiedTx.customer?.firstname, verifiedTx.customer?.lastname]
    .filter(Boolean)
    .join(' ')
    .trim();
  const telephonePayeur = verifiedTx.customer?.phone_number?.number ?? '';

  const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc(
    'valider_paiement_fedapay',
    {
      p_eleve_id: eleveId,
      p_montant: montant,
      p_reference_fedapay: String(verifiedTx.id),
      p_nom_payeur: nomPayeur || null,
      p_telephone_payeur: telephonePayeur || null,
      p_observations: `Paiement FedaPay vérifié serveur (${verifiedTx.reference ?? verifiedTx.id})`,
    }
  );

  if (rpcError) {
    console.error('[fedapay-webhook] Erreur RPC:', rpcError.message);
    return jsonResponse({ ok: false, error: 'Erreur lors de la validation en base.' }, 500);
  }

  return jsonResponse({ ok: true, result: rpcResult }, 200);
});
