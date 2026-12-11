// Renderiza o relatório de visagismo (sem innerHTML com dados da IA).
(() => {
  const FORMATO_LABEL = {
    oval: "Oval", redondo: "Redondo", quadrado: "Quadrado", retangular: "Retangular (alongado)",
    coracao: "Coração (triângulo invertido)", triangular: "Triangular", diamante: "Diamante",
  };
  const TEXTURA_LABEL = { liso: "Liso", ondulado: "Ondulado", cacheado: "Cacheado", crespo: "Crespo", nao_visivel: "Não visível" };
  const CONF_LABEL = { alta: "confiança alta", media: "confiança média", baixa: "confiança baixa" };

  // Silhuetas (viewBox 0 0 60 80) — markup estático nosso, seguro.
  const SHAPES = {
    oval: '<ellipse class="face" cx="30" cy="40" rx="20" ry="30"/>',
    redondo: '<ellipse class="face" cx="30" cy="40" rx="25" ry="27"/>',
    quadrado: '<rect class="face" x="7" y="11" width="46" height="58" rx="9"/>',
    retangular: '<rect class="face" x="12" y="5" width="36" height="70" rx="10"/>',
    coracao: '<path class="face" d="M7 18 Q10 6 30 6 Q50 6 53 18 L49 44 Q42 68 30 74 Q18 68 11 44 Z"/>',
    triangular: '<path class="face" d="M17 10 Q30 5 43 10 L52 52 Q52 72 30 74 Q8 72 8 52 Z"/>',
    diamante: '<path class="face" d="M30 5 Q40 6 43 18 L55 38 Q46 66 30 75 Q14 66 5 38 L17 18 Q20 6 30 5 Z"/>',
  };
  const shapeSvg = (f, extra = "") =>
    `<svg viewBox="0 0 60 80" aria-hidden="true">${SHAPES[f] || SHAPES.oval}${extra}</svg>`;
  const GUIDES = '<line class="guide" x1="2" y1="27" x2="58" y2="27"/><line class="guide" x1="2" y1="53" x2="58" y2="53"/><line class="guide" x1="30" y1="2" x2="30" y2="78"/>';

  const h = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function kv(pairs) {
    const dl = h("dl", "kv");
    pairs.filter(([, v]) => v).forEach(([k, v]) => {
      const d = h("div");
      d.append(h("dt", null, k), h("dd", null, v));
      dl.appendChild(d);
    });
    return dl;
  }

  function cutCard(c, i, opts) {
    const card = h("article", "cut" + (i === 0 ? " top" : ""));
    const head = h("div", "cut-head");
    const left = h("div");
    left.append(h("div", "cut-rank", i === 0 ? "Melhor opção" : `${i + 1}ª opção`), h("h4", null, c.nome));
    const sc = h("div", "big-score", String(Math.max(0, Math.min(100, c.nota | 0))));
    sc.appendChild(h("small", null, " /100"));
    head.append(left, sc);
    const bar = h("div", "bar");
    const fill = document.createElement("i");
    fill.style.width = Math.max(0, Math.min(100, c.nota | 0)) + "%";
    bar.appendChild(fill);

    const why = h("p");
    why.append(h("strong", null, "Por que combina: "), document.createTextNode(c.por_que || ""));

    const tech = h("div", "tech");
    [["Laterais e nuca", c.laterais], ["Topo", c.topo], ["Acabamento", c.acabamento]].forEach(([k, v]) => {
      if (!v) return;
      const d = h("div");
      d.append(h("b", null, k), document.createTextNode(v));
      tech.appendChild(d);
    });

    const ask = h("div", "ask");
    ask.append(h("b", null, "Como pedir ao barbeiro"), document.createTextNode(c.como_pedir || ""));

    const care = h("p");
    care.append(h("strong", null, "Manutenção: "), document.createTextNode(c.manutencao || ""));
    const fin = h("p");
    fin.append(h("strong", null, "Finalização: "), document.createTextNode(c.finalizacao || ""));

    card.append(head, bar, why, tech, ask, care, fin);
    if (opts.shop && opts.shop.whatsapp) {
      const a = h("a", "btn btn-ghost btn-sm no-print", "Agendar este corte");
      a.target = "_blank";
      a.rel = "noopener";
      a.href = "https://wa.me/" + encodeURIComponent(opts.shop.whatsapp) + "?text=" +
        encodeURIComponent(`Oi! Fiz a análise de visagismo da ${opts.shop.nome} e quero agendar: ${c.nome}.`);
      card.appendChild(a);
    }
    return card;
  }

  function list(items, cls, key, val) {
    const ul = h("ul", cls);
    (items || []).forEach((it) => {
      const li = h("li");
      li.append(h("strong", null, it[key] + ": "), document.createTextNode(it[val] || ""));
      ul.appendChild(li);
    });
    return ul;
  }

  function render(target, r, opts = {}) {
    target.textContent = "";
    const root = h("div", "report");

    if (!r.foto || !r.foto.ok) {
      const card = h("div", "card");
      card.append(h("h3", null, "Precisamos de outra foto"));
      (r.foto && r.foto.problemas || []).forEach((p) => card.appendChild(h("p", null, "• " + p)));
      if (r.foto && r.foto.dica) card.appendChild(h("p", null, r.foto.dica));
      card.appendChild(h("p", null, "Nenhum crédito foi usado."));
      root.appendChild(card);
      target.appendChild(root);
      return;
    }

    // Cabeçalho: formato do rosto
    const hero = h("section", "card r-hero");
    const fig = h("div");
    fig.innerHTML = shapeSvg(r.rosto.formato, GUIDES); // markup estático
    const info = h("div");
    info.appendChild(h("span", "eyebrow", opts.sample ? "Exemplo de relatório" : "Seu formato de rosto"));
    info.appendChild(h("h2", null, FORMATO_LABEL[r.rosto.formato] || r.rosto.formato));
    const tags = h("p");
    tags.style.margin = "8px 0 0";
    tags.appendChild(h("span", "pill" + (r.rosto.confianca === "alta" ? " good" : r.rosto.confianca === "baixa" ? " warn" : ""), CONF_LABEL[r.rosto.confianca] || ""));
    if (r.rosto.formato_secundario) {
      tags.append(" ", h("span", "pill", "com traços de " + (FORMATO_LABEL[r.rosto.formato_secundario] || r.rosto.formato_secundario).toLowerCase()));
    }
    info.appendChild(tags);
    if (r.resumo) {
      const p = h("p", null, r.resumo);
      p.style.margin = "12px 0 0";
      info.appendChild(p);
    }
    hero.append(fig, info);
    root.appendChild(hero);

    if (r.objetivo_visual) root.appendChild(h("p", "goal", r.objetivo_visual));

    // Diagnóstico
    const diag = h("section", "card");
    diag.appendChild(h("h3", null, "O que a IA observou"));
    diag.appendChild(kv([
      ["Proporções", r.rosto.proporcoes], ["Terços do rosto", r.rosto.tercos],
      ["Testa", r.rosto.testa], ["Maçãs do rosto", r.rosto.macas],
      ["Mandíbula", r.rosto.mandibula], ["Queixo", r.rosto.queixo],
      ["Cabelo", [TEXTURA_LABEL[r.cabelo.textura], r.cabelo.subtipo].filter(Boolean).join(" · ")],
      ["Espessura e densidade", [r.cabelo.espessura, r.cabelo.densidade && r.cabelo.densidade !== "nao_visivel" ? "densidade " + r.cabelo.densidade : ""].filter(Boolean).join(" · ")],
      ["Linha frontal", r.cabelo.linha_frontal], ["Redemoinhos", r.cabelo.redemoinhos],
      ["Comprimento atual", r.cabelo.comprimento_atual], ["Barba atual", r.barba_atual],
    ]));
    root.appendChild(diag);

    // Cortes
    const cutsSec = h("section");
    cutsSec.style.display = "grid";
    cutsSec.style.gap = "14px";
    cutsSec.appendChild(h("h3", null, "Cortes recomendados para você"));
    (r.cortes || []).forEach((c, i) => cutsSec.appendChild(cutCard(c, i, opts)));
    root.appendChild(cutsSec);

    const two = h("div", "grid");
    if (r.evitar && r.evitar.length) {
      const av = h("section", "card");
      av.append(h("h3", null, "Evite"), list(r.evitar, "avoid", "estilo", "motivo"));
      two.appendChild(av);
    }
    if (r.barba && r.barba.length) {
      const bd = h("section", "card");
      bd.append(h("h3", null, "Barba"), list(r.barba, "beard", "estilo", "por_que"));
      two.appendChild(bd);
    }
    if (two.children.length) root.appendChild(two);

    if (r.dicas_extras && r.dicas_extras.length) {
      const tips = h("section", "card");
      tips.appendChild(h("h3", null, "Dicas extras"));
      const ul = h("ul", "avoid");
      r.dicas_extras.forEach((t) => ul.appendChild(h("li", null, t)));
      tips.appendChild(ul);
      root.appendChild(tips);
    }

    root.appendChild(h("p", "disclaimer", "Sugestões feitas por IA a partir de foto. O barbeiro avalia pessoalmente fio, redemoinhos e formato da cabeça, e dá a palavra final."));
    target.appendChild(root);
  }

  // Texto para copiar/enviar ao barbeiro.
  function toText(r, shop) {
    if (!r.foto || !r.foto.ok) return "";
    const lines = [
      `Análise de visagismo${shop ? " — " + shop.nome : " — Bomraro IA"}`,
      `Rosto: ${FORMATO_LABEL[r.rosto.formato] || r.rosto.formato}${r.rosto.formato_secundario ? " (traços de " + (FORMATO_LABEL[r.rosto.formato_secundario] || "") + ")" : ""}`,
      `Cabelo: ${TEXTURA_LABEL[r.cabelo.textura] || ""} ${r.cabelo.subtipo || ""}`.trim(),
      r.objetivo_visual ? `Objetivo: ${r.objetivo_visual}` : "",
      "",
    ];
    (r.cortes || []).slice(0, 3).forEach((c, i) => {
      lines.push(`${i + 1}. ${c.nome} (${c.nota}/100)`);
      if (c.laterais) lines.push(`   Laterais: ${c.laterais}`);
      if (c.topo) lines.push(`   Topo: ${c.topo}`);
      if (c.acabamento) lines.push(`   Acabamento: ${c.acabamento}`);
      lines.push("");
    });
    return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();
  }

  // Relatório de exemplo (fictício) usado na landing.
  const SAMPLE = {
    foto: { ok: true, problemas: [], dica: "" },
    rosto: {
      formato: "quadrado", formato_secundario: "oval", confianca: "alta",
      proporcoes: "Comprimento cerca de 1,3× a largura; testa, maçãs e mandíbula com larguras próximas.",
      testa: "Média, linha reta.", macas: "Pouco marcadas.", mandibula: "Reta e angulosa, bem definida.",
      queixo: "Largo e reto.", tercos: "Equilibrados; terço inferior levemente maior.",
    },
    cabelo: {
      textura: "ondulado", subtipo: "2A", espessura: "Fio médio", densidade: "alta",
      linha_frontal: "Reta, sem entradas aparentes.", redemoinhos: "Leve redemoinho na coroa.", comprimento_atual: "Topo com uns 6 cm, laterais crescidas.",
    },
    barba_atual: "Barba por fazer, cobertura uniforme.",
    objetivo_visual: "Suavizar os ângulos da mandíbula com textura no topo, mantendo uma imagem moderna e fácil de arrumar.",
    cortes: [
      {
        nome: "Low fade com topo texturizado", catalogo_id: null, nota: 92,
        por_que: "A textura do ondulado no topo quebra a linha reta da mandíbula, e o degradê baixo mantém a largura equilibrada sem afinar demais o rosto.",
        laterais: "Degradê baixo começando no pente 0,5 acima da orelha e subindo até o 2.", topo: "5 a 7 cm, tesoura picotada para soltar a onda.",
        acabamento: "Pezinho natural; deixar mais comprimento na coroa por causa do redemoinho.",
        como_pedir: "Low fade começando no 0,5, topo de uns 6 cm picotado para ficar com textura, sem marcar o pezinho.",
        manutencao: "Retoque a cada 3 semanas.", finalizacao: "Cabelo úmido, um pouco de creme de pentear ou sea salt, secar com os dedos e finalizar com pomada fosca.",
      },
      {
        nome: "Crop francês", catalogo_id: null, nota: 85,
        por_que: "A franja curta e texturizada suaviza o terço superior e combina com a linha frontal reta.",
        laterais: "Mid fade do 1 ao 3.", topo: "3 a 4 cm com franja curta texturizada.", acabamento: "Franja reta e desconectada.",
        como_pedir: "Crop francês com mid fade, franja curta texturizada, topo de 3 a 4 cm.",
        manutencao: "Retoque a cada 3 a 4 semanas.", finalizacao: "Pó texturizador ou pomada fosca com os dedos, para a frente.",
      },
      {
        nome: "Social clássico com risca", catalogo_id: null, nota: 74,
        por_que: "Funciona bem com mandíbula marcada e passa uma imagem séria; perde um pouco da modernidade que você pediu.",
        laterais: "Tesoura ou máquina 3 nas laterais.", topo: "6 cm, risca lateral.", acabamento: "Contorno limpo.",
        como_pedir: "Social com risca do lado esquerdo, laterais no 3, topo de uns 6 cm.",
        manutencao: "Retoque a cada 4 semanas.", finalizacao: "Pente e pomada com brilho leve.",
      },
    ],
    evitar: [
      { estilo: "Buzz cut muito baixo", motivo: "Deixa a mandíbula angulosa como o principal destaque e endurece a expressão." },
      { estilo: "Laterais volumosas", motivo: "Aumentam a largura do rosto, que já é forte na base." },
    ],
    barba: [
      { estilo: "Barba curta com cantos arredondados (3 a 6 mm)", por_que: "Suaviza a mandíbula sem esconder a estrutura." },
    ],
    dicas_extras: ["Leve este relatório e peça ao barbeiro para avaliar o redemoinho da coroa antes de definir o comprimento do topo."],
    resumo: "Seu rosto é quadrado com traços de oval e o cabelo ondulado ajuda muito: um low fade com topo texturizado é o melhor caminho para um visual moderno e fácil.",
  };

  // Prévia grátis: formato do rosto + itens bloqueados da análise completa.
  const LOCKED = [
    ["Ranking de 3 a 5 cortes", "com nota de compatibilidade para o seu rosto"],
    ["Como pedir ao barbeiro", "frase pronta + máquina, pente e acabamento"],
    ["O que evitar", "os estilos que não favorecem você, e por quê"],
    ["Barba ideal e finalização", "formato de barba e passo a passo para arrumar"],
  ];

  function renderPreview(target, p, opts = {}) {
    target.textContent = "";
    const root = h("div", "report");

    if (!p.foto || !p.foto.ok) {
      const card = h("div", "card");
      card.append(h("h3", null, "Vamos tentar outra foto"));
      (p.foto && p.foto.problemas || []).forEach((x) => card.appendChild(h("p", null, "• " + x)));
      if (p.foto && p.foto.dica) card.appendChild(h("p", null, p.foto.dica));
      root.appendChild(card);
      target.appendChild(root);
      return;
    }

    const hero = h("section", "card r-hero");
    const fig = h("div");
    fig.innerHTML = shapeSvg(p.formato, GUIDES); // markup estático
    const info = h("div");
    info.appendChild(h("span", "eyebrow", "Sua prévia grátis"));
    info.appendChild(h("h2", null, "Rosto " + (FORMATO_LABEL[p.formato] || p.formato).toLowerCase()));
    const tags = h("p");
    tags.style.margin = "8px 0 0";
    tags.appendChild(h("span", "pill" + (p.confianca === "alta" ? " good" : p.confianca === "baixa" ? " warn" : ""), CONF_LABEL[p.confianca] || ""));
    if (p.formato_secundario) tags.append(" ", h("span", "pill", "com traços de " + (FORMATO_LABEL[p.formato_secundario] || "").toLowerCase()));
    if (p.textura && p.textura !== "nao_visivel") tags.append(" ", h("span", "pill", "cabelo " + TEXTURA_LABEL[p.textura].toLowerCase()));
    info.appendChild(tags);
    if (p.por_que) {
      const why = h("p", null, p.por_que);
      why.style.margin = "12px 0 0";
      info.appendChild(why);
    }
    hero.append(fig, info);
    root.appendChild(hero);

    if (p.direcao) {
      const goal = h("p", "goal");
      goal.append(h("strong", null, "O que o seu corte precisa: "), document.createTextNode(p.direcao));
      root.appendChild(goal);
    }

    const lock = h("section", "card locked");
    lock.appendChild(h("h3", null, "Na análise completa você recebe"));
    const ul = h("ul", "lock-list");
    LOCKED.forEach(([t, d]) => {
      const li = h("li");
      li.append(h("strong", null, t), h("span", null, d));
      ul.appendChild(li);
    });
    lock.appendChild(ul);
    const cta = h("button", "btn btn-primary btn-block no-print", "Desbloquear análise completa" + (opts.price ? " · " + opts.price : ""));
    cta.type = "button";
    cta.id = "btn-unlock";
    lock.appendChild(cta);
    lock.appendChild(h("p", "disclaimer", "Usa a mesma foto. Leva cerca de 1 minuto. Foto ruim não gasta crédito."));
    root.appendChild(lock);

    root.appendChild(h("p", "disclaimer", "Prévia feita por IA a partir de uma foto. A análise completa refaz a avaliação com mais detalhe e pode refinar o resultado."));
    target.appendChild(root);
  }

  window.Report = { render, renderPreview, toText, shapeSvg, SAMPLE, FORMATO_LABEL };
})();
