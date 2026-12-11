import { buildSystemPrompt } from "../../src/prompt.js";

const MAX_BODY_CHARS = 4_000_000;
const MAX_MESSAGES = 24;
const MAX_TEXT = 2000;
const USER_DAILY_LIMIT = 40;
const RL_TTL = 90000;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;
const MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const fail = (status, error) => json({ error }, status);

class BadRequest extends Error {}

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

async function getUser(request, env) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u && u.id ? u : null;
  } catch {
    return null;
  }
}

async function getShop(env, slug) {
  if (typeof slug !== "string" || !SLUG_RE.test(slug)) return null;
  try {
    const r = await fetch(
      `${env.SUPABASE_URL}/rest/v1/public_shops?slug=eq.${encodeURIComponent(slug)}&select=*&limit=1`,
      { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` } },
    );
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

// Contador no KV (não atômico, suficiente para controle de custo).
// Retorna true se ainda há cota e já contabiliza o uso.
async function checkRateLimit(env, userId, slug) {
  if (!env.RATE_KV) return { ok: true };
  const day = new Date().toISOString().slice(0, 10);
  const globalLimit = parseInt(env.GLOBAL_DAILY_LIMIT, 10) || 2000;
  const uKey = `rl:${userId}:${day}`;
  const gKey = `rl:global:${day}`;
  const sKey = `rl:shop:${slug}:${day}`;
  const shopLimit = parseInt(env.SHOP_DAILY_LIMIT, 10) || 500;
  const [u, g, sh] = await Promise.all([env.RATE_KV.get(uKey), env.RATE_KV.get(gKey), env.RATE_KV.get(sKey)]);
  const uCount = parseInt(u || "0", 10);
  const gCount = parseInt(g || "0", 10);
  const sCount = parseInt(sh || "0", 10);
  if (gCount >= globalLimit) {
    return { ok: false, msg: "Muita gente usando a IA hoje. Tente novamente amanhã ou fale direto com a barbearia." };
  }
  if (sCount >= shopLimit) {
    return { ok: false, msg: "A IA desta barbearia atingiu o limite de hoje. Tente amanhã ou fale direto com a barbearia." };
  }
  if (uCount >= USER_DAILY_LIMIT) {
    return { ok: false, msg: "Você atingiu o limite de mensagens de hoje. Volte amanhã!" };
  }
  await Promise.all([
    env.RATE_KV.put(uKey, String(uCount + 1), { expirationTtl: RL_TTL }),
    env.RATE_KV.put(gKey, String(gCount + 1), { expirationTtl: RL_TTL }),
    env.RATE_KV.put(sKey, String(sCount + 1), { expirationTtl: RL_TTL }),
  ]);
  return { ok: true };
}

export async function onRequestPost({ request, env }) {
  const user = await getUser(request, env);
  if (!user) return fail(401, "Faça login para continuar.");

  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return fail(413, "Foto grande demais. Tente outra.");

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "Requisição inválida.");
  }

  let messages;
  try {
    messages = sanitize(body && body.messages);
  } catch (e) {
    if (e instanceof BadRequest) return fail(400, e.message);
    throw e;
  }

  const shop = await getShop(env, body && body.shop);
  if (!shop) return fail(404, "Barbearia não encontrada ou inativa.");

  const rl = await checkRateLimit(env, user.id, shop.slug);
  if (!rl.ok) return fail(429, rl.msg);

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: env.MODEL || "claude-haiku-5-5",
        max_tokens: 700,
        system: [{ type: "text", text: buildSystemPrompt(shop), cache_control: { type: "ephemeral" } }],
        messages,
      }),
    });
    if (!r.ok) {
      // Loga só o status; nunca o corpo da requisição (pode conter foto).
      console.error("Anthropic API error, status:", r.status);
      return fail(502, "A IA está indisponível agora. Tente de novo.");
    }
    const data = await r.json();
    const reply = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("");
    return json({ reply });
  } catch (e) {
    console.error("Anthropic fetch failed:", e && e.name);
    return fail(502, "A IA está indisponível agora. Tente de novo.");
  }
}
