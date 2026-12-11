const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const slugify = (s) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

// Dados da barbearia vêm do dono: limita tamanho e formato antes de ir para o prompt.
export function cleanShop(row) {
  const r = row || {};
  const list = (a, n) => (Array.isArray(a) ? a.slice(0, n) : []);
  const seen = new Set();
  return {
    slug: str(r.slug, 40),
    nome: str(r.nome, 60),
    slogan: str(r.slogan, 140),
    endereco: str(r.endereco, 200),
    whatsapp: str(r.whatsapp, 15),
    catalog: list(r.catalog, 30).map((c) => {
      const nome = str(c && c.nome, 80);
      let id = slugify(str(c && c.id, 60) || nome) || "corte";
      while (seen.has(id)) id += "-2";
      seen.add(id);
      return {
        id,
        nome,
        descricao: str(c && c.descricao, 300),
        indicado_para: str(c && c.indicado_para, 200),
        manutencao: str(c && c.manutencao, 200),
      };
    }).filter((c) => c.nome),
    plans: list(r.plans, 10).map((p) => ({
      nome: str(p && p.nome, 60),
      preco: str(p && p.preco, 30),
      periodo: str(p && p.periodo, 30),
      inclui: list(p && p.inclui, 10).map((i) => str(i, 100)).filter(Boolean),
      indicado_para: str(p && p.indicado_para, 200),
    })).filter((p) => p.nome),
  };
}
