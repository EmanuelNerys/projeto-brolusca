(() => {
  const CFG = window.APP_CONFIG || {};
  const MAX_SIDE = 1280;
  const STORE_KEY = "bomraro:analise";
  const $ = (id) => document.getElementById(id);
  const el = {
    flow: $("flow"), login: $("login-card"), warn: $("cfg-warning"), dev: $("dev-banner"),
    userLabel: $("user-label"), logout: $("btn-logout"),
    s1: $("step-1"), sPrev: $("step-preview"), s3: $("step-2"), loading: $("loading"),
    loadingText: $("loading-text"), loadingSub: $("loading-sub"),
    fileF: $("file-frente"), fileL: $("file-lado"), dropF: $("drop-frente"), dropL: $("drop-lado"),
    consent: $("consent"), toPreview: $("to-preview"), backPhoto: $("back-photo"), back1: $("back-1"),
    run: $("btn-run"), photoStatus: $("photo-status"), preview: $("preview"),
    pay: $("pay-box"), obs: $("obs"),
    result: $("result"), report: $("report"), error: $("error"),
    copy: $("btn-copy"), print: $("btn-print"), again: $("btn-again"), waShop: $("btn-wa-shop"), copyStatus: $("copy-status"),
    title: $("title"), eyebrow: $("eyebrow"), brand: $("brand"),
    camStart: $("cam-start"), camBtn: $("btn-cam"), cam: $("cam"), camVideo: $("cam-video"), camOval: $("cam-oval"),
    camTip: $("cam-tip"), camBar: $("cam-bar"), camCancel: $("cam-cancel"), camSkip: $("cam-skip"),
    angles: $("angles"), quality: $("quality"), uploads: $("uploads"),
  };

  const slug = new URLSearchParams(location.search).get("b");
  let shop = null;
  let session = null;
  let photos = { frente: null, lado: null };
  let angulos = []; // ¾ de cada lado (câmera guiada)
  let medidas = null; // proporções medidas no aparelho (MediaPipe)
  let quality = { blocked: false, override: false };
  let camSession = null;
  let camStream = null;
  let preview = null;
  let wantUnlock = false;
  let lastReport = null;
  let canRun = true;
  let busy = false;

  // ---------- estado temporário no navegador (sobrevive ao redirect do login) ----------
  function save() {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({
        slug, preview, wantUnlock, medidas,
        angulos: angulos.map((a) => ({ media_type: a.media_type, data: a.data })),
        frente: photos.frente && { media_type: photos.frente.media_type, data: photos.frente.data },
        lado: photos.lado && { media_type: photos.lado.media_type, data: photos.lado.data },
      }));
    } catch { /* sem storage: segue sem persistir */ }
  }
  function load() {
    try {
      const s = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null");
      return s && s.slug === slug ? s : null;
    } catch { return null; }
  }
  function forget() {
    try { sessionStorage.removeItem(STORE_KEY); } catch { /* ok */ }
  }
  const withUrl = (p) => p && { ...p, url: "data:" + p.media_type + ";base64," + p.data };

  // ---------- barbearia (opcional: /analise?b=slug) ----------
  async function loadShop() {
    if (!slug || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return null;
    const sb = Auth.client();
    if (sb) {
      const { data } = await sb.from("public_shops").select("slug,nome,whatsapp,catalog").eq("slug", slug).maybeSingle();
      return data || null;
    }
    if (Auth.dev && slug === "demo") {
      try { return await (await fetch("/demo-shop.json")).json(); } catch { return null; }
    }
    return null;
  }

  // ---------- fotos ----------
  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const src = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(src);
        const url = canvas.toDataURL("image/jpeg", 0.86);
        resolve({ media_type: "image/jpeg", data: url.split(",")[1], url });
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("img")); };
      img.src = src;
    });
  }

  function showPhoto(drop, key, p) {
    let img = drop.querySelector("img");
    if (!img) { img = document.createElement("img"); img.alt = ""; drop.prepend(img); }
    img.src = p.url;
    drop.classList.add("filled");
    drop.querySelector("strong").textContent = key === "frente" ? "✓ Selfie de frente (trocar)" : "✓ Foto de lado (trocar)";
  }

  function bindDrop(input, drop, key) {
    input.addEventListener("change", async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      try {
        photos[key] = await resizeImage(f);
        showPhoto(drop, key, photos[key]);
        el.photoStatus.textContent = "";
        if (key === "frente") {
          preview = null; // nova selfie, nova prévia
          angulos = [];
          renderAngles();
          await checkQuality(photos.frente);
        }
      } catch {
        el.photoStatus.textContent = "Não consegui ler essa imagem. Tente outra.";
      }
      refresh();
    });
  }

  // ---------- qualidade da foto (no aparelho, grátis) ----------
  function loadImg(url) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  }

  async function checkQuality(photo) {
    medidas = null;
    quality = { blocked: false, override: false };
    showQuality({ checking: true });
    let ev;
    try {
      ev = await Face.analyzeImage(await loadImg(photo.url));
    } catch {
      showQuality(null); // detector indisponível neste aparelho: segue sem checagem
      return;
    }
    medidas = ev.medidas || null;
    quality.blocked = ev.blocking.length > 0;
    showQuality(ev);
    refresh();
  }

  function showQuality(ev) {
    const q = el.quality;
    q.textContent = "";
    if (!ev) { q.hidden = true; return; }
    q.hidden = false;
    if (ev.checking) { q.className = "quality warn"; q.textContent = "Conferindo a foto…"; return; }
    if (ev.camera) { q.className = "quality good"; q.textContent = "✓ Fotos capturadas e conferidas."; return; }
    const items = ev.blocking.length ? ev.blocking : ev.warnings;
    q.className = "quality " + (ev.blocking.length ? "bad" : items.length ? "warn" : "good");
    if (!items.length) { q.textContent = "✓ Foto boa: rosto de frente, inteiro e com luz suficiente."; return; }
    const title = document.createElement("strong");
    title.textContent = ev.blocking.length ? "Essa foto pode atrapalhar a análise:" : "Dá para usar, mas fica melhor se:";
    const ul = document.createElement("ul");
    items.forEach((t) => { const li = document.createElement("li"); li.textContent = t; ul.appendChild(li); });
    q.append(title, ul);
    if (ev.blocking.length) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "link";
      b.textContent = "Usar esta foto mesmo assim";
      b.addEventListener("click", () => { quality.override = true; b.remove(); refresh(); });
      q.appendChild(b);
    }
  }

  function renderAngles() {
    el.angles.textContent = "";
    el.angles.hidden = !angulos.length;
    angulos.forEach((a) => { const i = document.createElement("img"); i.src = a.url; i.alt = "Ângulo do rosto"; el.angles.appendChild(i); });
    if (angulos.length) {
      const t = document.createElement("span");
      t.textContent = `+ ${angulos.length} ângulo${angulos.length > 1 ? "s" : ""} do rosto (usados na análise completa)`;
      el.angles.appendChild(t);
    }
  }

  // ---------- câmera guiada ----------
  function canvasToPhoto(c, max) {
    const scale = Math.min(1, max / Math.max(c.width, c.height));
    const o = document.createElement("canvas");
    o.width = Math.round(c.width * scale);
    o.height = Math.round(c.height * scale);
    o.getContext("2d").drawImage(c, 0, 0, o.width, o.height);
    const url = o.toDataURL("image/jpeg", 0.86);
    return { media_type: "image/jpeg", data: url.split(",")[1], url };
  }

  function stopCamera() {
    if (camSession) camSession.stop();
    camSession = null;
    if (camStream) camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
    el.camVideo.srcObject = null;
    el.cam.hidden = true;
    el.camStart.hidden = false;
    el.uploads.hidden = false;
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      el.photoStatus.textContent = "Este navegador não libera a câmera. Envie uma foto da galeria.";
      return;
    }
    el.camStart.hidden = true;
    el.uploads.hidden = true;
    el.cam.hidden = false;
    el.camSkip.hidden = true;
    el.camTip.textContent = "Carregando a câmera…";
    el.camBar.style.width = "0";
    ["cs-front", "cs-side1", "cs-side2"].forEach((id, i) => { $(id).className = i === 0 ? "on" : ""; });
    const captured = { front: null, sides: [] };
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false,
      });
      el.camVideo.srcObject = camStream;
      await el.camVideo.play();
      camSession = await Face.guidedCamera(el.camVideo, {
        onUpdate({ phase, ok, tip, progress }) {
          el.camTip.textContent = tip;
          el.camOval.classList.toggle("ok", ok);
          el.camBar.style.width = Math.round(progress * 100) + "%";
          el.camSkip.hidden = phase === "front";
        },
        onCapture(phase, canvas, ev) {
          if (phase === "front") {
            captured.front = canvasToPhoto(canvas, MAX_SIDE);
            captured.medidas = ev.medidas;
            $("cs-front").className = "done";
            $("cs-side1").className = "on";
          } else {
            captured.sides.push(canvasToPhoto(canvas, 1024));
            $(phase === "side1" ? "cs-side1" : "cs-side2").className = "done";
            if (phase === "side1") $("cs-side2").className = "on";
          }
        },
        onDone() {
          if (!captured.front) return;
          photos.frente = captured.front;
          medidas = captured.medidas || null;
          angulos = captured.sides;
          preview = null;
          quality = { blocked: false, override: false };
          stopCamera();
          showPhoto(el.dropF, "frente", photos.frente);
          renderAngles();
          showQuality({ camera: true });
          refresh();
        },
      });
    } catch (e) {
      stopCamera();
      el.photoStatus.textContent = e && e.name === "NotAllowedError"
        ? "Você não liberou a câmera. Libere nas configurações do navegador ou envie uma foto."
        : "Não consegui abrir a câmera guiada neste aparelho. Envie uma foto da galeria.";
    }
  }

  function refresh() {
    el.toPreview.disabled = busy || !(photos.frente && el.consent.checked) || (quality.blocked && !quality.override);
    if (photos.frente && !el.consent.checked) el.photoStatus.textContent = "Marque o consentimento para continuar.";
    else if (!el.photoStatus.textContent.startsWith("Não")) el.photoStatus.textContent = "";
  }

  // ---------- navegação ----------
  const STEP_NUM = { 1: 1, preview: 2, 3: 3, loading: 4 };
  function step(n) {
    el.s1.hidden = n !== 1;
    el.sPrev.hidden = n !== "preview";
    el.s3.hidden = n !== 3;
    el.loading.hidden = !String(n).startsWith("loading");
    const cur = STEP_NUM[n] || (n === "loading-preview" ? 2 : 4);
    document.querySelectorAll(".stepper li").forEach((li) => li.classList.toggle("on", Number(li.dataset.step) <= cur));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showError(msg) {
    el.error.hidden = !msg;
    el.error.textContent = msg || "";
  }

  function rotate(messages, ms) {
    let i = 0;
    el.loadingText.textContent = messages[0];
    return setInterval(() => { i = Math.min(i + 1, messages.length - 1); el.loadingText.textContent = messages[i]; }, ms);
  }

  // ---------- prévia grátis ----------
  async function runPreview() {
    if (!photos.frente || busy) return;
    busy = true;
    showError("");
    step("loading-preview");
    el.loadingSub.textContent = "Leva só alguns segundos.";
    const timer = rotate(["Verificando a foto…", "Comparando testa, maçãs e mandíbula…", "Lendo o seu tipo de cabelo…"], 2500);
    try {
      const res = await fetch("/api/previa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ frente: { media_type: photos.frente.media_type, data: photos.frente.data }, medidas }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Algo deu errado. Tente de novo.");
      preview = data.preview;
      renderPreview();
      if (preview.foto && preview.foto.ok) save();
      step("preview");
    } catch (err) {
      step(1);
      showError(err.message);
    } finally {
      clearInterval(timer);
      busy = false;
      refresh();
    }
  }

  function renderPreview() {
    Report.renderPreview(el.preview, preview, { price: CFG.PRICE_ANALISE });
    const ok = preview.foto && preview.foto.ok;
    el.backPhoto.textContent = ok ? "Trocar foto" : "Enviar outra foto";
    const unlock = $("btn-unlock");
    if (unlock) unlock.addEventListener("click", startUnlock);
  }

  // ---------- desbloquear (login só aqui) ----------
  function startUnlock() {
    wantUnlock = true;
    if (session) return goQuestionnaire();
    if (!Auth.configured) { el.warn.hidden = false; return; }
    save();
    el.flow.hidden = true;
    el.login.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function goQuestionnaire() {
    el.login.hidden = true;
    el.flow.hidden = false;
    step(3);
    checkCredits();
  }

  // ---------- créditos / pagamento ----------
  async function api(method, body) {
    const res = await fetch("/api/analise", {
      method,
      headers: { "content-type": "application/json", Authorization: "Bearer " + (await Auth.token()) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  async function checkCredits() {
    const r = await api("GET");
    if (!r.ok) return;
    const { paywall, credits } = r.data;
    el.pay.textContent = "";
    if (!paywall) { el.pay.hidden = true; canRun = true; el.run.disabled = false; return; }
    el.pay.hidden = false;
    if (credits > 0) {
      el.pay.textContent = `Você tem ${credits} análise${credits > 1 ? "s" : ""} disponível${credits > 1 ? "is" : ""}. Foto ruim não gasta crédito.`;
      canRun = true;
    } else {
      canRun = false;
      const p = document.createElement("p");
      p.style.margin = "0 0 10px";
      p.textContent = `A análise completa custa ${CFG.PRICE_ANALISE || ""}. Depois de pagar, seu crédito aparece aqui.`;
      el.pay.appendChild(p);
      if (CFG.CHECKOUT_URL) {
        const a = document.createElement("a");
        a.className = "btn btn-primary btn-sm";
        a.href = CFG.CHECKOUT_URL;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = "Pagar com Pix ou cartão";
        const again = document.createElement("button");
        again.type = "button";
        again.className = "btn btn-ghost btn-sm";
        again.style.marginLeft = "8px";
        again.textContent = "Já paguei";
        again.addEventListener("click", checkCredits);
        el.pay.append(a, again);
      }
    }
    el.run.disabled = !canRun;
  }

  // ---------- análise completa ----------
  function answers() {
    const out = {};
    ["tempo", "retoque", "imagem", "ambiente", "comprimento", "barba"].forEach((k) => {
      const c = el.flow.querySelector(`input[name="${k}"]:checked`);
      if (c) out[k] = c.value;
    });
    if (el.obs.value.trim()) out.obs = el.obs.value.trim();
    return out;
  }

  async function run(e) {
    e.preventDefault();
    if (!photos.frente || !canRun || busy) return;
    busy = true;
    showError("");
    step("loading");
    el.loadingSub.textContent = "Isso leva cerca de 1 minuto. Não feche a página.";
    const timer = rotate([
      "Medindo as proporções do rosto…", "Comparando testa, maçãs e mandíbula…", "Lendo a textura e a densidade do cabelo…",
      "Observando a linha frontal…", "Cruzando com a sua rotina e estilo…", "Escolhendo os cortes que mais combinam…", "Escrevendo as instruções para o barbeiro…",
    ], 7000);
    try {
      const r = await api("POST", {
        frente: { media_type: photos.frente.media_type, data: photos.frente.data },
        lado: photos.lado ? { media_type: photos.lado.media_type, data: photos.lado.data } : undefined,
        angulos: angulos.length ? angulos.map((a) => ({ media_type: a.media_type, data: a.data })) : undefined,
        medidas,
        respostas: answers(),
        triagem: preview && preview.foto && preview.foto.ok ? preview.formato : undefined,
        shop: shop ? shop.slug : undefined,
      });
      if (!r.ok) {
        if (r.data.code === "no_credits") { step(3); await checkCredits(); return; }
        throw new Error(r.data.error || "Algo deu errado. Tente de novo.");
      }
      lastReport = r.data.report;
      const ok = lastReport.foto && lastReport.foto.ok;
      if (ok) forget();
      el.flow.hidden = true;
      el.result.hidden = false;
      Report.render(el.report, lastReport, { shop: r.data.shop });
      el.copy.hidden = !ok;
      el.print.hidden = !ok;
      el.again.textContent = ok ? "Nova análise" : "Enviar outra foto";
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      step(3);
      showError(err.message);
    } finally {
      clearInterval(timer);
      busy = false;
    }
  }

  function restart() {
    forget();
    el.result.hidden = true;
    el.flow.hidden = false;
    photos = { frente: null, lado: null };
    preview = null;
    wantUnlock = false;
    angulos = [];
    medidas = null;
    quality = { blocked: false, override: false };
    renderAngles();
    showQuality(null);
    [el.dropF, el.dropL].forEach((d) => {
      d.classList.remove("filled");
      const img = d.querySelector("img");
      if (img) img.remove();
    });
    el.dropF.querySelector("strong").textContent = "📷 Selfie de frente";
    el.dropL.querySelector("strong").textContent = "Foto de lado";
    el.fileF.value = ""; el.fileL.value = "";
    refresh();
    step(1);
  }

  // ---------- init ----------
  function onSession(s) {
    session = s;
    el.warn.hidden = Auth.configured || Auth.dev;
    el.dev.hidden = !Auth.dev;
    el.logout.hidden = !s || Auth.dev;
    el.userLabel.textContent = s && s.user ? s.user.email || "" : "";
    if (s && wantUnlock && el.result.hidden) goQuestionnaire();
  }

  (async () => {
    shop = await loadShop();
    if (slug && !shop) {
      el.eyebrow.textContent = "Barbearia não encontrada";
    } else if (shop) {
      document.title = `Análise de visagismo — ${shop.nome}`;
      el.eyebrow.textContent = `Análise de visagismo · ${shop.nome}`;
      el.title.textContent = "Qual corte da casa combina com você?";
      el.brand.textContent = shop.nome;
      el.brand.href = "/b/" + shop.slug;
      if (shop.whatsapp) {
        el.waShop.hidden = false;
        el.waShop.href = "https://wa.me/" + encodeURIComponent(shop.whatsapp) + "?text=" +
          encodeURIComponent(`Oi! Fiz a análise de visagismo da ${shop.nome} e quero agendar um horário.`);
      }
    }

    bindDrop(el.fileF, el.dropF, "frente");
    bindDrop(el.fileL, el.dropL, "lado");
    el.consent.addEventListener("change", refresh);
    el.toPreview.addEventListener("click", runPreview);
    el.camBtn.addEventListener("click", startCamera);
    el.camCancel.addEventListener("click", stopCamera);
    el.camSkip.addEventListener("click", () => camSession && camSession.skip());
    // Baixa o detector na primeira interação (não pesa a página para quem só olha).
    const warm = () => { Face.preload(); };
    el.camBtn.addEventListener("pointerdown", warm, { once: true });
    el.dropF.addEventListener("pointerdown", warm, { once: true });
    el.backPhoto.addEventListener("click", () => step(1));
    el.back1.addEventListener("click", () => step(preview ? "preview" : 1));
    el.flow.addEventListener("submit", run);
    el.again.addEventListener("click", restart);
    el.print.addEventListener("click", () => window.print());
    el.copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(Report.toText(lastReport, shop));
        el.copyStatus.textContent = "Copiado! Cole no WhatsApp ou mostre ao barbeiro.";
      } catch {
        el.copyStatus.textContent = "Não consegui copiar. Use “Salvar em PDF”.";
      }
    });
    el.logout.addEventListener("click", async () => { await Auth.signOut(); forget(); location.reload(); });
    Auth.wireLogin({
      google: $("btn-google"), emailForm: $("email-form"), email: $("email"), status: $("login-status"),
      redirectTo: location.href,
    });

    // Volta do login (ou recarregou a página): recupera selfie e prévia.
    const saved = load();
    if (saved && saved.frente) {
      photos.frente = withUrl(saved.frente);
      photos.lado = withUrl(saved.lado);
      showPhoto(el.dropF, "frente", photos.frente);
      if (photos.lado) showPhoto(el.dropL, "lado", photos.lado);
      angulos = (saved.angulos || []).map(withUrl);
      medidas = saved.medidas || null;
      renderAngles();
      el.consent.checked = true;
      if (saved.preview) {
        preview = saved.preview;
        renderPreview();
        step("preview");
      }
      wantUnlock = !!saved.wantUnlock;
    }
    el.flow.hidden = false;
    refresh();
    Auth.init(onSession);
  })();
})();
