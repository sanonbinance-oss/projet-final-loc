import { GoogleGenAI, ThinkingLevel } from '@google/genai';

interface ReqLike {
  method?: string;
  body?: unknown;
}

interface ResLike {
  status: (code: number) => ResLike;
  json: (data: Record<string, unknown>) => void;
}

const SITE_GUIDE = `
EduPay Scolarité — Portail officiel des parents :
- Paiement en ligne de scolarité via FedaPay (recherche par matricule ou nom complet, suivi des paiements et reçu officiel PDF/imprimable).
- Demande d'admission en ligne (avec justificatifs bulletin du 3ème trimestre et extrait de naissance).
- Messages : suivi des décisions du secrétariat.
- Grille tarifaire et vérification QR des reçus.
- Pour toute question urgente ou dossier particulier, contactez directement le Secrétariat.
`;

export default async function handler(req: ReqLike, res: ResLike): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Méthode non autorisée.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      ok: false,
      error: "L'assistant automatisé n'est pas configuré. Contactez le Secrétariat.",
    });
    return;
  }

  const body = (req.body ?? {}) as {
    question?: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
  };

  const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
  if (!question) {
    res.status(400).json({ ok: false, error: 'Question vide.' });
    return;
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const contents = [
      ...(Array.isArray(body.history)
        ? body.history.slice(-6).map((h) => ({
            role: h.role === 'model' ? 'model' : 'user',
            parts: [{ text: String(h.text || '').slice(0, 1000) }],
          }))
        : []),
      { role: 'user', parts: [{ text: question }] },
    ];

    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents,
      config: {
        systemInstruction: `Tu es l'assistant d'accueil du Secrétariat EduPay Scolarité. Réponds brièvement en français, avec politesse, uniquement sur la base de ces informations :\n${SITE_GUIDE}`,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });

    res.status(200).json({
      ok: true,
      answer: response.text || 'Veuillez contacter le Secrétariat pour plus de précisions.',
    });
  } catch {
    res.status(500).json({
      ok: false,
      error: "Impossible d'obtenir une réponse pour le moment.",
    });
  }
}
