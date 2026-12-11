import { buildAnalysisPrompt, analysisSchema, cleanProfile, profileToText, triagemToText } from "../../src/visagismo.js";
import {
  json, fail, client, getUser, getShop, checkRateLimit,
  creditBalance, consumeCredit, paywallOn, MEDIA_TYPES,
} from "../../src/server.js";
import { cleanMedidas, medidasToText } from "../../src/medidas.js";

const MAX_BODY_CHARS = 3_000_000;
const ANALYSIS_DAILY_LIMIT = 6;

function readImage(img, label) {
  if (
    !img || typeof img !== "object" || !MEDIA_TYPES.has(img.media_type) ||
    typeof img.data !== "string" || img.data.length < 1000 || !/^[A-Za-z0-9+/=]+$/.test(img.data)
  ) return null;
  return [
    { type: "text", text: label },
    { type: "image", source: { type: "base64", media_type: img.media_type, data: img.data } },
  ];
}

// GET /api/analise → saldo de créditos e se o paywall está ligado.
export async function onRequestGet({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return fail(401, "Faça login para continuar.");
  try {
    const credits = await creditBalance(env, request);
    return json({ paywall: paywallOn(env), credits: Number.isFinite(credits) ? credits : null });
  } catch {
    return fail(502, "Não foi possível consultar seus créditos.");
  }
}

// POST /api/analise → relatório de visagismo (JSON estruturado).
export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return fail(401, "Faça login para continuar.");

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return fail(413, "Foto grande demais. Tente outra.");
  let body;
  try { body = JSON.parse(raw); } catch { return fail(400, "Requisição inválida."); }

  const front = readImage(body && body.frente, "Foto 1 — de frente:");
  if (!front) return fail(400, "Envie uma selfie de frente.");
  const side = body.lado ? readImage(body.lado, "Foto 2 — de perfil/lado (use para nuca, coroa, perfil do queixo e volume):") : [];
  if (side === null) return fail(400, "Foto de perfil inválida.");

  // Até 2 ângulos extras capturados pela câmera guiada (¾ de cada lado).
  const angulos = [];
  if (Array.isArray(body.angulos)) {
    for (const [i, a] of body.angulos.slice(0, 2).entries()) {
      const blk = readImage(a, `Foto ${2 + side.length / 2 + i} — rosto virado (¾ de um lado; use para volume lateral, coroa e perfil):`);
      if (!blk) return fail(400, "Foto de ângulo inválida.");
      angulos.push(...blk);
    }
  }

  let shop = null;
  if (body.shop) {
    shop = await getShop(request, env, body.shop);
    if (!shop) return fail(404, "Barbearia não encontrada ou inativa.");
  }

  try {
    if ((await creditBalance(env, request)) < 1) {
      return fail(402, "Você não tem análises disponíveis.", { code: "no_credits" });
    }
  } catch {
    return fail(502, "Não foi possível consultar seus créditos.");
  }

  const rl = await checkRateLimit(env, { userId: user.id, slug: shop && shop.slug, kind: "analise", userLimit: ANALYSIS_DAILY_LIMIT });
  if (!rl.ok) return fail(429, rl.msg);

  const profile = cleanProfile(body.respostas);
  const content = [
    ...front,
    ...side,
    ...angulos,
    {
      type: "text",
      text: `Respostas do questionário do cliente:\n${profileToText(profile)}\n\nFaça a análise de visagismo completa seguindo o protocolo e responda no formato JSON pedido.${medidasToText(cleanMedidas(body.medidas))}${triagemToText(body.triagem)}`,
    },
  ];

  let msg;
  try {
    msg = await client(env).beta.messages.create({
      model: env.ANALYSIS_MODEL || "claude-opus-5-5",
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: {
        effort: env.ANALYSIS_EFFORT || "high",
        format: { type: "json_schema", schema: analysisSchema(shop) },
      },
      // Se o modelo principal recusar por engano, a API tenta outro modelo na mesma chamada.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: buildAnalysisPrompt(shop), cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
    });
  } catch (e) {
    // Loga só status/tipo; nunca o corpo (contém a foto).
    console.error("Anthropic error:", e && e.status, e && e.name);
    return fail(502, "A IA está indisponível agora. Tente de novo em instantes. Nenhum crédito foi usado.");
  }

  if (msg.stop_reason === "refusal") {
    return fail(422, "Não consegui analisar essa foto. Tente outra selfie de frente, com boa luz. Nenhum crédito foi usado.");
  }
  if (msg.stop_reason === "max_tokens") {
    console.error("analise: max_tokens");
    return fail(502, "A análise ficou incompleta. Tente de novo. Nenhum crédito foi usado.");
  }

  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let report;
  try { report = JSON.parse(text); } catch {
    console.error("analise: JSON inválido");
    return fail(502, "A análise veio com erro. Tente de novo. Nenhum crédito foi usado.");
  }

  // Foto ruim não consome crédito: o cliente só paga por uma análise de verdade.
  if (report.foto && report.foto.ok && Array.isArray(report.cortes) && report.cortes.length) {
    try {
      await consumeCredit(env, request);
    } catch (e) {
      console.error("consume credit failed:", e && e.message);
    }
    report.cortes.sort((a, b) => (b.nota || 0) - (a.nota || 0));
  }

  return json({ report, shop: shop ? { slug: shop.slug, nome: shop.nome, whatsapp: shop.whatsapp || "" } : null });
}
