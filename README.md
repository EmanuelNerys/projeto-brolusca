# Bomraro IA

Visagismo com IA para clientes de todo o Brasil e para barbearias.

- **Prévia grátis (sem cadastro)**: `/api/previa` (Haiku, `PREVIEW_MODEL`) devolve formato do rosto, confiança, textura e direção do corte. Limite de 3 por IP/dia e `PREVIEW_DAILY_LIMIT` global (precisa do KV `RATE_KV`). O login só é pedido ao desbloquear a análise completa; a selfie fica no `sessionStorage` do navegador até lá.
- **Câmera guiada + checagem no aparelho**: `public/face.js` usa o MediaPipe Face Landmarker (grátis, roda no navegador) para guiar a câmera, capturar frente e ¾ de cada lado automaticamente, barrar foto ruim antes de gastar com IA e medir proporções (`src/medidas.js`) que vão junto para o Claude. Câmera exige HTTPS ou `localhost`.
- **Cliente final (B2C)**: em `/analise` manda selfie (+ foto de lado opcional), responde 6 perguntas e recebe um **relatório de visagismo pago**: formato do rosto com confiança, leitura do cabelo, 3 a 5 cortes em ranking com nota, instruções técnicas e frase pronta para o barbeiro, o que evitar, barba e finalização. Foto ruim não consome crédito.
- **Barbearias (B2B)**: página `/b/<slug>` com chat de IA e análise (`/analise?b=<slug>`) que recomenda **só cortes do catálogo** da barbearia.

Rotas: `/` landing · `/analise` análise · `/b/<slug>` barbearia · `/painel` dono · `/privacidade`

- Front estático (HTML/CSS/JS puro) em Cloudflare Pages (`public/`)
- Backend: Pages Functions `functions/api/analise.js` (relatório JSON estruturado) e `functions/api/chat.js`
- IA: SDK `@anthropic-ai/sdk`. Análise: `ANALYSIS_MODEL` (padrão `claude-opus-5-5`, effort `high`, structured outputs + fallback automático se houver recusa). Chat: `MODEL` (padrão `claude-haiku-5-5`)
- Prompts: `src/visagismo.js` (base de conhecimento, protocolo da análise e schema) e `src/prompt.js` (chat)
- Login: Supabase Auth · Créditos: tabela `analysis_credits` · Limite de uso: Cloudflare KV (`RATE_KV`)

> ⚠️ `public/demo-shop.json` é uma barbearia de **EXEMPLO**, usada só em dev local.

### Rodar local sem Supabase (modo dev)
```bash
cp .dev.vars.example .dev.vars   # coloque sua ANTHROPIC_API_KEY real; DEV_BYPASS_AUTH=1 e PAYWALL=off
npm install
npx wrangler pages dev public --port 8790
```
Em `localhost` sem Supabase no `config.js`, o front entra sem login e a análise é grátis.

### Pagamento
`PAYWALL=on` exige crédito. Hoje: link de pagamento em `CHECKOUT_URL` (`public/config.js`) e crédito liberado por SQL (ver fim de `supabase/schema.sql`). Próximo passo: webhook do Mercado Pago/Stripe creditando automaticamente.

## Regras do projeto

1. A chave da Anthropic **nunca** vai para o front nem para o git (só secret do Cloudflare e `.dev.vars`).
2. Fotos **não são armazenadas** em lugar nenhum; só trafegam até a API. O corpo das requisições não é logado.
3. A IA sempre se identifica como assistente de IA, nunca como o barbeiro.
4. Imagens e logo vêm do barbeiro e entram em `public/assets/` (não copiar do Instagram).
5. LGPD: consentimento antes da foto e página `/privacidade`.
6. Custo baixo: Haiku por padrão + limites por usuário (40/dia), por barbearia (`SHOP_DAILY_LIMIT`) e global (`GLOBAL_DAILY_LIMIT`).

## Passo a passo

### 1. Supabase
1. Crie um projeto em <https://supabase.com>.
2. Authentication → Providers: habilite **Google** (crie as credenciais OAuth no Google Cloud, com o callback do Supabase) e **Email**.
3. Authentication → URL Configuration:
   - **Site URL**: URL de produção (ex.: `https://bomraro-ia.pages.dev`)
   - **Redirect URLs**: `http://localhost:8788/**` e `https://bomraro-ia.pages.dev/**`
4. Copie a **Project URL** e a **anon key** (pública) para:
   - `public/config.js` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, e `WHATSAPP` com DDI+DDD, só dígitos)
   - `wrangler.toml` (`[vars]`)

### 1b. Banco (multi-barbearia)
Rode [supabase/schema.sql](supabase/schema.sql) no SQL Editor do Supabase. Ele cria a tabela `shops` (RLS: cada dono só vê/edita a sua) e a visão pública `public_shops`.

**Ativar uma barbearia** (cobrança fora do sistema por enquanto): depois que o dono se cadastrar em `/painel` e você combinar o pagamento, rode
```sql
update public.shops set ativo = true where slug = 'slug-da-barbearia';
```
Para a demonstração do botão "Ver demonstração", cadastre e ative uma barbearia com slug `demo`.

### 2. KV (limite de uso)
```bash
npx wrangler kv namespace create RATE_KV
```
Cole o `id` retornado no bloco `[[kv_namespaces]]` do `wrangler.toml` e descomente. Sem o KV não há limite de uso.

### 3. Chave da Anthropic
- Local: `cp .dev.vars.example .dev.vars` e preencha `ANTHROPIC_API_KEY`.
- Produção (Pages):
  ```bash
  npx wrangler pages secret put ANTHROPIC_API_KEY --project-name bomraro-ia
  ```
- **Defina um limite de gasto mensal** no Console da Anthropic (Settings → Limits).

### 4. Rodar local
```bash
npm install
npm run dev     # http://localhost:8788
```

### 5. Deploy
```bash
npx wrangler pages project create bomraro-ia --production-branch main   # só na primeira vez
npm run deploy
```
Depois, atualize Site URL / Redirect URLs no Supabase com o domínio final.

## Estrutura
```
public/        index.html (produto), shop.html + app.js (/b/<slug>), painel.html + painel.js, config.js, privacidade.html, _redirects
supabase/      schema.sql
src/prompt.js  system prompt dinâmico por barbearia (regras de visagismo editáveis)
functions/api/chat.js
wrangler.toml
```

## Segurança / privacidade
- `sanitize()` valida formato, tamanho, tipos de imagem (jpeg/png/webp) e no máx. 1 imagem.
- A foto é redimensionada no navegador (1024px, JPEG 0.85) e descartada após a resposta.
- Erros da Anthropic são logados só com o status; nada é devolvido ao cliente além de mensagem genérica.
# projeto-brolusca
# projeto-brolusca
