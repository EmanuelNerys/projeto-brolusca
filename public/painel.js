(() => {
  const CFG = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const el = {
    warn: $("cfg-warning"), login: $("login-card"), form: $("shop-form"), logout: $("btn-logout"),
    google: $("btn-google"), emailForm: $("email-form"), email: $("email"), loginStatus: $("login-status"),
    state: $("state"), urlPreview: $("url-preview"), saveStatus: $("save-status"),
    catRows: $("catalog-rows"), planRows: $("plan-rows"), addCut: $("add-cut"), addPlan: $("add-plan"),
  };

  const CUT_FIELDS = [
    ["nome", "Nome do corte", "input"],
    ["descricao", "Descrição", "textarea"],
    ["indicado_para", "Indicado para", "input"],
    ["manutencao", "Manutenção", "input"],
  ];
  const PLAN_FIELDS = [
    ["nome", "Nome do plano", "input"],
    ["preco", "Preço (ex.: R$ 99,90)", "input"],
    ["periodo", "Período (ex.: por mês)", "input"],
    ["inclui", "O que inclui (um item por linha)", "textarea"],
    ["indicado_para", "Indicado para", "input"],
  ];

  let sb = null;
  let session = null;
  let shop = null; // linha existente do dono (ou null)

  function configured() {
    return CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase;
  }

  // ---------- linhas dinâmicas (catálogo/planos) ----------
  function addRow(container, fields, values, limit) {
    if (container.children.length >= limit) return;
    const row = document.createElement("div");
    row.className = "row card";
    fields.forEach(([key, label, kind]) => {
      const lab = document.createElement("label");
      lab.textContent = label;
      const inp = document.createElement(kind);
      inp.dataset.key = key;
      inp.maxLength = key === "descricao" ? 300 : 200;
      if (kind === "textarea") inp.rows = key === "inclui" ? 3 : 2;
      const v = values && values[key];
      inp.value = Array.isArray(v) ? v.join("\n") : v || "";
      lab.appendChild(inp);
      row.appendChild(lab);
    });
    if (container === el.planRows) {
      const lab = document.createElement("label");
      lab.className = "inline";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.dataset.key = "destaque";
      cb.checked = !!(values && values.destaque);
      lab.append(cb, document.createTextNode(" Destacar este plano"));
      row.appendChild(lab);
    }
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "btn btn-ghost btn-sm";
    rm.textContent = "Remover";
    rm.addEventListener("click", () => row.remove());
    row.appendChild(rm);
    container.appendChild(row);
  }

  function readRows(container) {
    return [...container.children].map((row) => {
      const o = {};
      row.querySelectorAll("[data-key]").forEach((i) => {
        const k = i.dataset.key;
        if (i.type === "checkbox") o[k] = i.checked;
        else if (k === "inclui") o[k] = i.value.split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 10);
        else o[k] = i.value.trim();
      });
      return o;
    }).filter((o) => o.nome);
  }

  // ---------- carregar / salvar ----------
  function showState() {
    if (!shop) {
      el.state.textContent = "Preencha os dados abaixo e salve para cadastrar sua barbearia.";
    } else if (!shop.ativo) {
      el.state.textContent = "Cadastro salvo. Aguardando ativação pela Bomraro IA — você será avisado quando o site estiver no ar.";
    } else {
      el.state.textContent = "";
      const a = document.createElement("a");
      a.href = "/b/" + shop.slug;
      a.textContent = location.origin + "/b/" + shop.slug;
      el.state.append("✅ Ativa: ", a);
    }
  }

  async function loadShop() {
    const { data, error } = await sb.from("shops").select("*").eq("owner_id", session.user.id).maybeSingle();
    if (error) { el.saveStatus.textContent = "Erro ao carregar seus dados."; return; }
    shop = data;
    const f = el.form.elements;
    ["nome", "slug", "slogan", "endereco", "whatsapp"].forEach((k) => { f[k].value = (shop && shop[k]) || ""; });
    el.catRows.textContent = "";
    el.planRows.textContent = "";
    ((shop && shop.catalog) || []).forEach((c) => addRow(el.catRows, CUT_FIELDS, c, 30));
    ((shop && shop.plans) || []).forEach((p) => addRow(el.planRows, PLAN_FIELDS, p, 10));
    previewUrl();
    showState();
  }

  function previewUrl() {
    const v = el.form.elements.slug.value;
    el.urlPreview.textContent = v ? "Seu site: " + location.origin + "/b/" + v : "";
  }

  async function save(e) {
    e.preventDefault();
    const f = el.form.elements;
    const payload = {
      nome: f.nome.value.trim(),
      slug: f.slug.value.trim(),
      slogan: f.slogan.value.trim() || null,
      endereco: f.endereco.value.trim() || null,
      whatsapp: f.whatsapp.value.trim() || null,
      catalog: readRows(el.catRows),
      plans: readRows(el.planRows),
    };
    el.saveStatus.textContent = "Salvando…";
    const q = shop
      ? sb.from("shops").update(payload).eq("id", shop.id)
      : sb.from("shops").insert({ ...payload, owner_id: session.user.id });
    const { error } = await q;
    if (error) {
      el.saveStatus.textContent = error.code === "23505"
        ? "Esse endereço já está em uso. Escolha outro."
        : "Não foi possível salvar. Confira os campos.";
      return;
    }
    el.saveStatus.textContent = "Salvo!";
    await loadShop();
  }

  // ---------- auth ----------
  function updateUI() {
    const ok = configured();
    el.warn.hidden = !!ok;
    el.login.hidden = !ok || !!session;
    el.form.hidden = !ok || !session;
    el.logout.hidden = !session;
    if (ok && session) loadShop();
  }

  function init() {
    if (!configured()) return updateUI();
    sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    const redirectTo = location.origin + "/painel";
    sb.auth.getSession().then(({ data }) => { session = data.session; updateUI(); });
    sb.auth.onAuthStateChange((_e, s) => {
      const changed = (s && s.user && s.user.id) !== (session && session.user && session.user.id);
      session = s;
      if (changed) updateUI();
    });
    el.google.addEventListener("click", () => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } }));
    el.emailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      el.loginStatus.textContent = "Enviando…";
      const { error } = await sb.auth.signInWithOtp({ email: el.email.value.trim(), options: { emailRedirectTo: redirectTo } });
      el.loginStatus.textContent = error ? "Não foi possível enviar o link. Tente de novo." : "Pronto! Confira seu e-mail e clique no link de acesso.";
    });
    el.logout.addEventListener("click", () => sb.auth.signOut());
    el.form.addEventListener("submit", save);
    el.form.elements.slug.addEventListener("input", previewUrl);
    el.addCut.addEventListener("click", () => addRow(el.catRows, CUT_FIELDS, null, 30));
    el.addPlan.addEventListener("click", () => addRow(el.planRows, PLAN_FIELDS, null, 10));
  }

  init();
})();
