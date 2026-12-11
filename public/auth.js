// Login compartilhado (Supabase) + modo dev local sem Supabase.
(() => {
  const CFG = window.APP_CONFIG || {};
  const configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  // Em localhost sem Supabase, entra como usuário de teste (o backend só aceita com DEV_BYPASS_AUTH=1).
  const dev = !configured && local;
  const DEV_SESSION = { access_token: "dev", user: { email: "modo-dev@localhost" } };

  let sb = null;
  let session = null;
  const client = () => (sb = sb || window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY));

  async function init(onChange) {
    if (dev) { session = DEV_SESSION; onChange(session); return; }
    if (!configured) { onChange(null); return; }
    const { data } = await client().auth.getSession();
    session = data.session;
    onChange(session);
    client().auth.onAuthStateChange((_e, s) => { session = s; onChange(s); });
  }

  async function token() {
    if (dev) return "dev";
    if (!configured) return "";
    const { data } = await client().auth.getSession();
    return (data.session && data.session.access_token) || "";
  }

  function wireLogin({ google, emailForm, email, status, redirectTo }) {
    if (!configured) return;
    google && google.addEventListener("click", () => {
      client().auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    });
    emailForm && emailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      status.textContent = "Enviando…";
      const { error } = await client().auth.signInWithOtp({
        email: email.value.trim(), options: { emailRedirectTo: redirectTo },
      });
      status.textContent = error ? "Não foi possível enviar o link. Tente de novo." : "Pronto! Confira seu e-mail e clique no link de acesso.";
    });
  }

  async function signOut() {
    if (configured) await client().auth.signOut();
  }

  window.Auth = { configured, dev, init, token, wireLogin, signOut, client: () => (configured ? client() : null) };
})();
