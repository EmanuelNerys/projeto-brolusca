(() => {
  const CFG = window.APP_CONFIG || {};
  const MAX_USER_MSGS = 12;
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const MAX_SIDE = 1024;
  const DEFAULT_PHOTO_TEXT = "Analise meu rosto e sugira os melhores cortes pra mim.";
  const greeting = () =>
    "Oi! Eu sou a IA da " + (shop ? shop.nome : "barbearia") +
    " 🤖 (não sou o barbeiro). Posso sugerir cortes, falar de barba e cuidados e tirar dúvidas sobre os planos. Para sugerir um corte, mande uma selfie de frente, com boa luz e sem boné.";

  const $ = (id) => document.getElementById(id);
  const el = {
    warn: $("cfg-warning"), login: $("login-card"), chat: $("chat-card"), logout: $("btn-logout"),
    google: $("btn-google"), emailForm: $("email-form"), email: $("email"), loginStatus: $("login-status"),
    userLabel: $("user-label"), newBtn: $("btn-new"), messages: $("messages"),
    preview: $("photo-preview"), thumb: $("photo-thumb"), removePhoto: $("btn-remove-photo"),
    consentBox: $("consent-box"), consent: $("consent"),
    form: $("chat-form"), file: $("file"), photoBtn: $("btn-photo"), text: $("text"), send: $("btn-send"),
    wa: $("btn-whatsapp"), catalog: $("catalog"), plans: $("plans"),
    brand: $("brand"), analise: $("btn-analise"), badge: $("badge"), slogan: $("slogan"), address: $("address"), secCuts: $("cortes"), secPlans: $("planos"),
  };

  let sb = null;
  let shop = null; // dados da barbearia (/b/<slug>)
  const slug = (location.pathname.match(/^\/b\/([a-z0-9-]+)/) || [])[1] || "demo";
  let session = null;
  let history = []; // formato da API da Anthropic
  let userCount = 0;
  let photoSent = false;
  let pending = null; // { media_type, data, url }
  let busy = false;

  // ---------- helpers de DOM seguros (sem innerHTML) ----------
  function richText(target, text) {
    target.textContent = "";
    String(text).split("\n").forEach((line, i) => {
      if (i > 0) target.appendChild(document.createElement("br"));
      line.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) {
          const b = document.createElement("strong");
          b.textContent = part.slice(2, -2);
          target.appendChild(b);
        } else if (part) {
          target.appendChild(document.createTextNode(part));
        }
      });
    });
  }

  function addMsg(kind, text, imgUrl) {
    const div = document.createElement("div");
    div.className = "msg " + kind;
    if (imgUrl) {
      const img = document.createElement("img");
      img.src = imgUrl;
      img.alt = "Sua selfie";
      div.appendChild(img);
    }
    const span = document.createElement("span");
    richText(span, text);
    div.appendChild(span);
    el.messages.appendChild(div);
    el.messages.scrollTop = el.messages.scrollHeight;
    return div;
  }

  // ---------- catálogo ----------
  function renderCatalog(items) {
    el.catalog.textContent = "";
    el.secCuts.hidden = !items.length;
    {
      items.forEach((c) => {
        const card = document.createElement("article");
        card.className = "card";
        const h = document.createElement("h3");
        h.textContent = c.nome;
        card.appendChild(h);
        [["", c.descricao], ["Indicado para: ", c.indicado_para], ["Manutenção: ", c.manutencao]].forEach(([label, val]) => {
          const p = document.createElement("p");
          if (label) {
            const s = document.createElement("strong");
            s.textContent = label;
            p.appendChild(s);
          }
          p.appendChild(document.createTextNode(val || ""));
          card.appendChild(p);
        });
        el.catalog.appendChild(card);
      });
    }
  }

  // ---------- planos ----------
  function renderPlans(items) {
    el.plans.textContent = "";
    el.secPlans.hidden = !items.length;
    {
      items.forEach((pl) => {
        const card = document.createElement("article");
        card.className = "card" + (pl.destaque ? " featured" : "");
        const h = document.createElement("h3");
        h.textContent = pl.nome;
        const price = document.createElement("div");
        price.className = "price";
        price.textContent = pl.preco + " ";
        const small = document.createElement("small");
        small.textContent = pl.periodo;
        price.appendChild(small);
        const ul = document.createElement("ul");
        (pl.inclui || []).forEach((t) => {
          const li = document.createElement("li");
          li.textContent = t;
          ul.appendChild(li);
        });
        const p = document.createElement("p");
        p.textContent = pl.indicado_para || "";
        card.append(h, price, ul, p);
        if (shop.whatsapp) {
          const a = document.createElement("a");
          a.className = "btn " + (pl.destaque ? "btn-primary" : "btn-ghost");
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = "Quero este plano";
          a.href = "https://wa.me/" + encodeURIComponent(shop.whatsapp) +
            "?text=" + encodeURIComponent("Oi! Tenho interesse no plano " + pl.nome + " da " + shop.nome + ".");
          card.appendChild(a);
        }
        el.plans.appendChild(card);
      });
    }
  }

  // ---------- barbearia ----------
  async function loadShop() {
    if (configured()) {
      sb = sb || window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
      const { data, error } = await sb
        .from("public_shops").select("*").eq("slug", slug).maybeSingle();
      if (!error && data) return data;
      return null;
    }
    // Sem Supabase (dev local): mostra a barbearia de demonstração.
    try { return await (await fetch("/demo-shop.json")).json(); } catch { return null; }
  }

  function renderShop() {
    document.title = shop.nome + " — Assistente de IA";
    el.brand.textContent = shop.nome;
    el.badge.textContent = "Assistente de IA da " + shop.nome;
    el.slogan.textContent = shop.slogan || "";
    if (shop.endereco) {
      el.address.hidden = false;
      el.address.textContent = "";
      const a = document.createElement("a");
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "📍 " + shop.endereco;
      a.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(shop.endereco);
      el.address.appendChild(a);
    }
    el.analise.href = "/analise?b=" + encodeURIComponent(shop.slug || slug);
    renderCatalog(shop.catalog || []);
    renderPlans(shop.plans || []);
    if (shop.whatsapp) {
      el.wa.hidden = false;
      el.wa.href = "https://wa.me/" + encodeURIComponent(shop.whatsapp) +
        "?text=" + encodeURIComponent("Oi! Usei a IA da " + shop.nome + " e quero agendar um horário.");
    }
  }

  function showNotFound() {
    document.querySelector("main").textContent = "";
    const box = document.createElement("section");
    box.className = "section";
    const h = document.createElement("h2");
    h.textContent = "Barbearia não encontrada";
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Este endereço não existe ou a barbearia ainda não foi ativada.";
    box.append(h, p);
    document.querySelector("main").appendChild(box);
  }

  // ---------- auth ----------
  function configured() {
    return CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase;
  }
  // Dev local sem Supabase: entra sem login (backend precisa de DEV_BYPASS_AUTH=1).
  const devMode = () => !configured() && LOCAL;

  function updateUI() {
    const ok = configured() || devMode();
    el.warn.hidden = !!ok;
    el.login.hidden = !ok || !!session;
    el.chat.hidden = !ok || !session;
    el.logout.hidden = !session || devMode();
    if (session) {
      el.userLabel.textContent = session.user && session.user.email ? session.user.email : "";
      if (!el.messages.children.length) resetChat();
    }
  }

  function initAuth() {
    if (devMode()) { session = { user: { email: "modo dev (sem login)" } }; return updateUI(); }
    if (!configured()) return updateUI();
    sb = sb || window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    sb.auth.getSession().then(({ data }) => { session = data.session; updateUI(); });
    sb.auth.onAuthStateChange((_evt, s) => { session = s; updateUI(); });

    const redirectTo = location.origin + "/#app";
    el.google.addEventListener("click", () => {
      sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    });
    el.emailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      el.loginStatus.textContent = "Enviando…";
      const { error } = await sb.auth.signInWithOtp({
        email: el.email.value.trim(),
        options: { emailRedirectTo: redirectTo },
      });
      el.loginStatus.textContent = error
        ? "Não foi possível enviar o link. Tente de novo."
        : "Pronto! Confira seu e-mail e clique no link de acesso.";
    });
    el.logout.addEventListener("click", async () => {
      await sb.auth.signOut();
      resetChat();
    });
  }

  // ---------- chat ----------
  function resetChat() {
    history = [];
    userCount = 0;
    photoSent = false;
    clearPhoto();
    el.messages.textContent = "";
    el.text.value = "";
    addMsg("bot", greeting());
    refreshControls();
  }

  function refreshControls() {
    const full = userCount >= MAX_USER_MSGS;
    el.photoBtn.disabled = photoSent || busy || full;
    el.send.disabled = busy || full;
    el.text.disabled = busy || full;
    el.text.placeholder = full ? "Limite da conversa atingido. Inicie uma nova." : "Escreva sua mensagem…";
    el.consentBox.hidden = !pending;
  }

  function clearPhoto() {
    pending = null;
    el.file.value = "";
    el.preview.hidden = true;
    el.thumb.removeAttribute("src");
    el.consentBox.hidden = true;
  }

  function showPhoto(p) {
    pending = p;
    el.thumb.src = p.url;
    el.preview.hidden = false;
    el.consentBox.hidden = false;
  }

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const src = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(src);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve({ media_type: "image/jpeg", data: dataUrl.split(",")[1], url: dataUrl });
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("img")); };
      img.src = src;
    });
  }

  async function send() {
    if (busy) return;
    const typed = el.text.value.trim();
    if (!typed && !pending) return;
    if (pending && !el.consent.checked) {
      addMsg("error", "Marque o consentimento para enviar sua foto.");
      return;
    }

    const photo = pending;
    const text = typed || (photo ? DEFAULT_PHOTO_TEXT : "");
    const content = photo
      ? [{ type: "image", source: { type: "base64", media_type: photo.media_type, data: photo.data } }, { type: "text", text }]
      : text;

    history.push({ role: "user", content });
    userCount++;
    if (photo) photoSent = true;
    const bubble = addMsg("user", text, photo && photo.url);
    el.text.value = "";
    clearPhoto();
    busy = true;
    refreshControls();
    const typing = addMsg("bot typing", "Digitando…");

    try {
      let token = "dev";
      if (!devMode()) {
        const { data } = await sb.auth.getSession();
        token = data.session && data.session.access_token;
      }
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ messages: history, shop: slug }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Algo deu errado. Tente de novo.");
      history.push({ role: "assistant", content: body.reply });
      typing.remove();
      addMsg("bot", body.reply);
    } catch (err) {
      // desfaz a última mensagem para permitir nova tentativa
      history.pop();
      userCount--;
      bubble.remove();
      typing.remove();
      el.text.value = typed;
      if (photo) { photoSent = false; showPhoto(photo); }
      addMsg("error", err.message || "Algo deu errado. Tente de novo.");
    } finally {
      busy = false;
      refreshControls();
      if (userCount >= MAX_USER_MSGS) addMsg("bot", "Chegamos ao limite desta conversa. Toque em “Nova conversa” para recomeçar.");
    }
  }

  function initChat() {
    el.photoBtn.addEventListener("click", () => el.file.click());
    el.file.addEventListener("change", async () => {
      const f = el.file.files && el.file.files[0];
      if (!f) return;
      try {
        showPhoto(await resizeImage(f));
      } catch {
        addMsg("error", "Não consegui ler essa imagem. Tente outra.");
      }
      refreshControls();
    });
    el.removePhoto.addEventListener("click", () => { clearPhoto(); refreshControls(); });
    el.form.addEventListener("submit", (e) => { e.preventDefault(); send(); });
    el.newBtn.addEventListener("click", resetChat);
  }

  (async () => {
    shop = await loadShop();
    if (!shop) return showNotFound();
    renderShop();
    initChat();
    initAuth();
  })();
})();
