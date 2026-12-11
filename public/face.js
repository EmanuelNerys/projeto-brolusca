// Detecção de rosto no navegador (MediaPipe Face Landmarker). Grátis, roda no aparelho:
// a imagem não sai do celular nesta etapa. Usado para checar a qualidade da foto,
// guiar a câmera e medir proporções que vão junto para a IA.
(() => {
  const VERSION = "0.10.21";
  const LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`;
  const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
  const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

  // Índices da malha de 478 pontos.
  const P = {
    top: 10, chin: 152, noseTip: 1, subnasal: 2,
    cheekL: 234, cheekR: 454, // maior largura (maçãs/zigomático)
    jawL: 172, jawR: 397, // ângulo da mandíbula
    foreheadL: 54, foreheadR: 284, // testa (alto)
    eyeOutL: 33, eyeOutR: 263,
    browL: 105, browR: 334,
  };

  let visionP = null;
  const landmarkers = {};

  function loadVision() {
    if (!visionP) {
      visionP = import(LIB).then(async (m) => ({ m, fileset: await m.FilesetResolver.forVisionTasks(WASM) }));
      visionP.catch(() => { visionP = null; });
    }
    return visionP;
  }

  async function getLandmarker(mode) {
    if (landmarkers[mode]) return landmarkers[mode];
    const { m, fileset } = await loadVision();
    const make = (delegate) => m.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: mode, numFaces: 2, outputFaceBlendshapes: true,
    });
    let lm;
    try { lm = await make("GPU"); } catch { lm = await make("CPU"); }
    landmarkers[mode] = lm;
    return lm;
  }

  // ---------- geometria ----------
  const dist = (a, b, W, H) => Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
  const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

  function pose(lm, W, H) {
    const L = lm[P.cheekL], R = lm[P.cheekR], n = lm[P.noseTip];
    // 0 = de frente; negativo/positivo = virado para um lado ou outro (aprox. -1..1)
    const yaw = ((n.x - L.x) / ((R.x - L.x) || 1e-6) - 0.5) * 2;
    const e1 = lm[P.eyeOutL], e2 = lm[P.eyeOutR];
    const roll = Math.atan2((e2.y - e1.y) * H, (e2.x - e1.x) * W) * 180 / Math.PI;
    // pitch: posição do nariz entre sobrancelhas e queixo (≈0,45–0,6 de frente)
    const browY = (lm[P.browL].y + lm[P.browR].y) / 2;
    const pitch = (n.y - browY) / ((lm[P.chin].y - browY) || 1e-6);
    return { yaw, roll, pitch };
  }

  function box(lm) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const p of lm) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }

  function measures(lm, W, H) {
    const cheeks = dist(lm[P.cheekL], lm[P.cheekR], W, H);
    const jaw = dist(lm[P.jawL], lm[P.jawR], W, H);
    const forehead = dist(lm[P.foreheadL], lm[P.foreheadR], W, H);
    const length = dist(lm[P.top], lm[P.chin], W, H);
    const browMid = { x: (lm[P.browL].x + lm[P.browR].x) / 2, y: (lm[P.browL].y + lm[P.browR].y) / 2 };
    const middle = dist(browMid, lm[P.subnasal], W, H);
    const lower = dist(lm[P.subnasal], lm[P.chin], W, H);
    return {
      testa_sobre_macas: round(forehead / cheeks),
      mandibula_sobre_macas: round(jaw / cheeks),
      comprimento_sobre_largura: round(length / cheeks),
      terco_medio_sobre_inferior: round(middle / lower),
    };
  }

  // Brilho médio da região do rosto (0–255).
  function brightness(source, W, H, b) {
    try {
      const c = document.createElement("canvas");
      c.width = 48; c.height = 48;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(source, b.x0 * W, b.y0 * H, b.w * W, b.h * H, 0, 0, 48, 48);
      const d = g.getImageData(0, 0, 48, 48).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      return s / (d.length / 4);
    } catch { return null; }
  }

  // ---------- avaliação de um resultado ----------
  // blocking: impede seguir. warnings: avisa, mas deixa seguir. tip: instrução curta para a câmera.
  function evaluate(res, source, W, H, { expect = "front" } = {}) {
    const faces = (res && res.faceLandmarks) || [];
    if (!faces.length) return { blocking: ["Não encontrei um rosto na foto."], warnings: [], tip: "Enquadre o rosto na moldura" };
    if (faces.length > 1) return { blocking: ["Aparece mais de uma pessoa. Envie uma foto só sua."], warnings: [], tip: "Só uma pessoa na imagem" };
    const lm = faces[0];
    const b = box(lm);
    const ps = pose(lm, W, H);
    const blocking = [], warnings = [];
    let tip = "";

    const cut = b.x0 < 0.01 || b.y0 < 0.01 || b.x1 > 0.99 || b.y1 > 0.99;
    if (cut) { blocking.push("O rosto está cortado. Mostre da testa ao queixo."); tip = tip || "Afaste um pouco o celular"; }
    const size = b.w; // fração da largura da imagem
    if (size < 0.22) { blocking.push("O rosto está muito longe. Aproxime o celular."); tip = tip || "Aproxime um pouco"; }
    else if (size > 0.78) { warnings.push("O celular está perto demais, o que pode distorcer o rosto. Estique mais o braço."); tip = tip || "Afaste um pouco o celular"; }

    if (expect === "front") {
      if (Math.abs(ps.yaw) > 0.18) { blocking.push("O rosto está virado. Olhe direto para a câmera."); tip = tip || "Olhe direto para a câmera"; }
      else if (Math.abs(ps.yaw) > 0.1) { warnings.push("O rosto está levemente virado."); tip = tip || "Olhe direto para a câmera"; }
      if (Math.abs(ps.roll) > 10) { warnings.push("A cabeça está inclinada para o lado."); tip = tip || "Deixe a cabeça reta"; }
      if (ps.pitch < 0.36) { warnings.push("O queixo está muito para cima ou a câmera está baixa."); tip = tip || "Celular na altura dos olhos"; }
      else if (ps.pitch > 0.66) { warnings.push("O queixo está muito para baixo ou a câmera está alta."); tip = tip || "Celular na altura dos olhos"; }
    }

    const shapes = res.faceBlendshapes && res.faceBlendshapes[0] && res.faceBlendshapes[0].categories;
    if (shapes) {
      const get = (n) => (shapes.find((c) => c.categoryName === n) || {}).score || 0;
      if (get("eyeBlinkLeft") > 0.6 && get("eyeBlinkRight") > 0.6) { warnings.push("Os olhos parecem fechados."); tip = tip || "Abra os olhos"; }
      if (get("jawOpen") > 0.35) { warnings.push("A boca está aberta, o que muda o formato do queixo."); tip = tip || "Feche a boca, expressão neutra"; }
    }

    const lum = brightness(source, W, H, b);
    if (lum != null && lum < 55) { blocking.push("A foto está escura demais."); tip = tip || "Procure mais luz, de frente"; }
    else if (lum != null && lum < 80) { warnings.push("A luz está fraca."); tip = tip || "Procure mais luz, de frente"; }
    else if (lum != null && lum > 225) { warnings.push("A foto está muito estourada de luz."); tip = tip || "Evite luz forte direta"; }

    return {
      blocking, warnings, tip, pose: ps, size,
      medidas: !blocking.length && expect === "front" ? { ...measures(lm, W, H), giro: round(ps.yaw), inclinacao_graus: round(ps.roll, 0) } : null,
    };
  }

  // ---------- API pública ----------
  async function analyzeImage(img) {
    const lm = await getLandmarker("IMAGE");
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    return evaluate(lm.detect(img), img, W, H, { expect: "front" });
  }

  // Câmera guiada: frente → um lado → outro lado. onUpdate({phase, tip, ok}), onCapture(phase, canvas, result)
  async function guidedCamera(video, { onUpdate, onCapture, onDone }) {
    const lm = await getLandmarker("VIDEO");
    let phase = "front", goodSince = 0, firstSide = 0, stopped = false, last = 0;
    const HOLD = 700;

    function grab() {
      const c = document.createElement("canvas");
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      return c;
    }

    function tick(now) {
      if (stopped) return;
      if (now - last > 90 && video.readyState >= 2) {
        last = now;
        const W = video.videoWidth, H = video.videoHeight;
        const res = lm.detectForVideo(video, now);
        if (phase === "front") {
          const ev = evaluate(res, video, W, H, { expect: "front" });
          // Luz fraca não impede a captura; o resto (pose, distância, olhos, boca) sim.
          const ok = !ev.blocking.length && !ev.warnings.some((w) => !/luz/i.test(w));
          if (ok) {
            if (!goodSince) goodSince = now;
            onUpdate({ phase, ok: true, tip: "Perfeito, fique parado…", progress: Math.min(1, (now - goodSince) / HOLD) });
            if (now - goodSince > HOLD) {
              onCapture("front", grab(), ev);
              phase = "side1"; goodSince = 0;
            }
          } else {
            goodSince = 0;
            onUpdate({ phase, ok: false, tip: ev.tip || ev.blocking[0] || "Olhe para a câmera", progress: 0 });
          }
        } else {
          const ev = evaluate(res, video, W, H, { expect: "side" });
          const yaw = ev.pose ? ev.pose.yaw : 0;
          const wantSign = phase === "side1" ? 0 : -firstSide;
          const turned = Math.abs(yaw) > 0.42 && Math.abs(yaw) < 0.95 && (wantSign === 0 || Math.sign(yaw) === wantSign);
          const ok = !ev.blocking.length && turned;
          if (ok) {
            if (!goodSince) goodSince = now;
            onUpdate({ phase, ok: true, tip: "Isso! Segure…", progress: Math.min(1, (now - goodSince) / 450) });
            if (now - goodSince > 450) {
              if (phase === "side1") firstSide = Math.sign(yaw);
              onCapture(phase, grab(), ev);
              goodSince = 0;
              if (phase === "side1") phase = "side2";
              else { stop(); onDone(); return; }
            }
          } else {
            goodSince = 0;
            const msg = ev.blocking.length && !/virado/.test(ev.blocking[0]) ? ev.tip
              : phase === "side1" ? "Vire o rosto devagar para um lado" : "Agora vire devagar para o outro lado";
            onUpdate({ phase, ok: false, tip: msg, progress: 0 });
          }
        }
      }
      requestAnimationFrame(tick);
    }
    function stop() { stopped = true; }
    requestAnimationFrame(tick);
    return { stop, skip: () => { stop(); onDone(); } };
  }

  window.Face = { preload: () => getLandmarker("IMAGE").then(() => true, () => false), analyzeImage, guidedCamera };
})();
