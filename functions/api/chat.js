import { buildSystemPrompt } from "../../src/prompt.js";
import { json, fail, BadRequest, client, getUser, getShop, checkRateLimit, MEDIA_TYPES } from "../../src/server.js";

const MAX_BODY_CHARS = 4_000_000;
const MAX_MESSAGES = 24;
const MAX_TEXT = 2000;
const USER_DAILY_LIMIT = 40;

function sanitize(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new BadRequest("Conversa inválida.");
  }
  let images = 0;
  const out = messages.map((m, i) => {
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (!m || typeof m !== "object" || m.role !== expected) throw new BadRequest("Conversa inválida.");
    const text = (t) => {
      if (typeof t !== "string" || !t.trim() || t.length > MAX_TEXT) throw new BadRequest("Texto inválido.");
      return t;
    };
    if (typeof m.content === "string") return { role: m.role, content: text(m.content) };
    if (!Array.isArray(m.content) || m.content.length < 1 || m.content.length > 4) {
      throw new BadRequest("Conteúdo inválido.");
    }
    const blocks = m.content.map((b) => {
      if (b && b.type === "text") return { type: "text", text: text(b.text) };
      if (b && b.type === "image" && m.role === "user") {
        const s = b.source;
        if (
          !s || s.type !== "base64" || !MEDIA_TYPES.has(s.media_type) ||
          typeof s.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(s.data)
        ) throw new BadRequest("Imagem inválida.");
        if (++images > 1) throw new BadRequest("Apenas uma foto por conversa.");
        return { type: "image", source: { type: "base64", media_type: s.media_type, data: s.data } };
      }
      throw new BadRequest("Conteúdo inválido.");
    });
    return { role: m.role, content: blocks };
  });
  if (out[out.length - 1].role !== "user") throw new BadRequest("Conversa inválida.");
  return out;
}

export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return fail(401, "Faça login para continuar.");

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return fail(413, "Foto grande demais. Tente outra.");

  let body;
  try { body = JSON.parse(raw); } catch { return fail(400, "Requisição inválida."); }

  let messages;
  try {
    messages = sanitize(body && body.messages);
  } catch (e) {
    if (e instanceof BadRequest) return fail(400, e.message);
    throw e;
  }

  const shop = await getShop(request, env, body && body.shop);
  if (!shop) return fail(404, "Barbearia não encontrada ou inativa.");

  const rl = await checkRateLimit(env, { userId: user.id, slug: shop.slug, kind: "chat", userLimit: USER_DAILY_LIMIT });
  if (!rl.ok) return fail(429, rl.msg);

  try {
    const msg = await client(env).messages.create({
      model: env.MODEL || "claude-haiku-5-5",
      max_tokens: 4000,
      output_config: { effort: env.CHAT_EFFORT || "low" },
      system: [{ type: "text", text: buildSystemPrompt(shop), cache_control: { type: "ephemeral" } }],
      messages,
    });
    if (msg.stop_reason === "refusal") {
      return json({ reply: "Não consigo ajudar com isso. Posso falar de cortes, barba, cuidados e da barbearia. 🙂" });
    }
    const reply = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    if (!reply) return fail(502, "A IA não respondeu. Tente de novo.");
    return json({ reply });
  } catch (e) {
    // Loga só status/tipo; nunca o corpo da requisição (pode conter foto).
    console.error("Anthropic error:", e && e.status, e && e.name);
    return fail(502, "A IA está indisponível agora. Tente de novo.");
  }
}
