// Utilitários compartilhados pelas Pages Functions.
import Anthropic from "@anthropic-ai/sdk";

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;
export const MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const RL_TTL = 90000;

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const fail = (status, error, extra) => json({ error, ...extra }, status);

export class BadRequest extends Error {}

export function client(env) {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
}

// Modo dev: só quando DEV_BYPASS_AUTH=1 (em .dev.vars). Nunca ative em produção.
export const isDev = (env) => env.DEV_BYPASS_AUTH === "1";

const supabaseReady = (env) =>
  env.SUPABASE_URL && env.SUPABASE_ANON_KEY && !env.SUPABASE_URL.includes("SEU-PROJETO");

export function bearer(request) {
  const auth = request.headers.get("authorization") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
}

export async function getUser(request, env) {
  const token = bearer(request);
  if (supabaseReady(env) && token && token !== "dev") {
    try {
      const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
        headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
      });
      if (r.ok) {
        const u = await r.json();
        if (u && u.id) return u;
      }
    } catch { /* cai no null abaixo */ }
  }
  if (isDev(env)) return { id: "dev", email: "dev@localhost", dev: true };
  return null;
}

export async function getShop(request, env, slug) {
  if (typeof slug !== "string" || !SLUG_RE.test(slug)) return null;
  if (supabaseReady(env)) {
    try {
      const r = await fetch(
        `${env.SUPABASE_URL}/rest/v1/public_shops?slug=eq.${encodeURIComponent(slug)}&select=*&limit=1`,
        { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` } },
      );
      if (r.ok) {
        const rows = await r.json();
        if (Array.isArray(rows) && rows[0]) return rows[0];
      }
    } catch { /* segue */ }
  }
  // Dev local sem Supabase: barbearia de demonstração.
  if (isDev(env) && slug === "demo" && env.ASSETS) {
    try {
      const r = await env.ASSETS.fetch(new URL("/demo-shop.json", request.url));
      if (r.ok) return await r.json();
    } catch { /* segue */ }
  }
  return null;
}

// Contador no KV (não atômico, suficiente para controle de custo).
export async function checkRateLimit(env, { userId, slug, kind = "chat", userLimit, globalName = "global", globalLimit: gl }) {
  if (!env.RATE_KV) return { ok: true };
  const day = new Date().toISOString().slice(0, 10);
  const keys = {
    u: `rl:${kind}:${userId}:${day}`,
    g: `rl:${globalName}:${day}`,
    s: slug ? `rl:shop:${slug}:${day}` : null,
  };
  const globalLimit = gl || parseInt(env.GLOBAL_DAILY_LIMIT, 10) || 2000;
  const shopLimit = parseInt(env.SHOP_DAILY_LIMIT, 10) || 500;
  const [u, g, s] = await Promise.all([
    env.RATE_KV.get(keys.u), env.RATE_KV.get(keys.g), keys.s ? env.RATE_KV.get(keys.s) : null,
  ]);
  const n = (v) => parseInt(v || "0", 10);
  if (n(g) >= globalLimit) return { ok: false, msg: "Muita gente usando a IA hoje. Tente novamente mais tarde." };
  if (keys.s && n(s) >= shopLimit) return { ok: false, msg: "A IA desta barbearia atingiu o limite de hoje. Tente amanhã." };
  if (n(u) >= userLimit) return { ok: false, msg: "Você atingiu o limite de hoje. Volte amanhã!" };
  const puts = [
    env.RATE_KV.put(keys.u, String(n(u) + 1), { expirationTtl: RL_TTL }),
    env.RATE_KV.put(keys.g, String(n(g) + 1), { expirationTtl: RL_TTL }),
  ];
  if (keys.s) puts.push(env.RATE_KV.put(keys.s, String(n(s) + 1), { expirationTtl: RL_TTL }));
  await Promise.all(puts);
  return { ok: true };
}

export const clientIp = (request) =>
  request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "local";

// ---------- créditos da análise paga ----------
export const paywallOn = (env) => env.PAYWALL === "on";

async function rpc(env, token, fn) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: "{}",
  });
  if (!r.ok) throw new Error(`rpc ${fn} ${r.status}`);
  return r.json();
}

export async function creditBalance(env, request) {
  if (!paywallOn(env)) return Infinity;
  return Number(await rpc(env, bearer(request), "my_analysis_credits")) || 0;
}

export async function consumeCredit(env, request) {
  if (!paywallOn(env)) return true;
  return (await rpc(env, bearer(request), "consume_analysis_credit")) === true;
}
