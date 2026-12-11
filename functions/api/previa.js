import { PREVIEW_PROMPT, previewSchema } from "../../src/visagismo.js";
import { json, fail, client, checkRateLimit, clientIp, MEDIA_TYPES } from "../../src/server.js";
import { cleanMedidas, medidasToText } from "../../src/medidas.js";

// Prévia grátis: sem login, limitada por IP e por um teto diário global.
const MAX_BODY_CHARS = 1_500_000;
const IP_DAILY_LIMIT = 3;

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return fail(413, "Foto grande demais. Tente outra.");
  let body;
  try { body = JSON.parse(raw); } catch { return fail(400, "Requisição inválida."); }

  const img = body && body.frente;
  if (
    !img || !MEDIA_TYPES.has(img.media_type) || typeof img.data !== "string" ||
    img.data.length < 1000 || !/^[A-Za-z0-9+/=]+$/.test(img.data)
  ) return fail(400, "Envie uma selfie de frente.");

  const rl = await checkRateLimit(env, {
    userId: "ip:" + clientIp(request),
    kind: "previa",
    userLimit: IP_DAILY_LIMIT,
    globalName: "previa-global",
    globalLimit: parseInt(env.PREVIEW_DAILY_LIMIT, 10) || 1000,
  });
  if (!rl.ok) return fail(429, "Você já usou as prévias grátis de hoje. Faça a análise completa ou volte amanhã.");

  let msg;
  try {
    msg = await client(env).messages.create({
      model: env.PREVIEW_MODEL || "claude-haiku-5-5",
      max_tokens: 3000,
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: previewSchema() },
      },
      system: [{ type: "text", text: PREVIEW_PROMPT, cache_control: { type: "ephemeral" } }],
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: img.media_type, data: img.data } },
          { type: "text", text: "Faça a triagem gratuita desta selfie no formato JSON pedido." + medidasToText(cleanMedidas(body.medidas)) },
        ],
      }],
    });
  } catch (e) {
    console.error("Anthropic error (previa):", e && e.status, e && e.name);
    return fail(502, "A IA está indisponível agora. Tente de novo em instantes.");
  }

  if (msg.stop_reason === "refusal") {
    return fail(422, "Não consegui analisar essa foto. Tente outra selfie de frente, com boa luz.");
  }
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return json({ preview: JSON.parse(text) });
  } catch {
    console.error("previa: JSON inválido, stop:", msg.stop_reason);
    return fail(502, "Algo deu errado na prévia. Tente de novo.");
  }
}
