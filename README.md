# Bomraro IA

Plataforma de IA para barbearias. Cada barbearia tem sua página `/b/<slug>` com um assistente de IA: o cliente manda uma selfie e recebe cortes **somente do catálogo da barbearia**; a IA também fala de barba, cor, cuidados e planos, e leva ao WhatsApp para agendar (ela não agenda).

- `/` landing do produto · `/painel` painel do dono · `/b/<slug>` página da barbearia

- Front estático (HTML/CSS/JS puro) em Cloudflare Pages (`public/`)
- Backend: Pages Function `functions/api/chat.js`
- Login: Supabase Auth (Google + link por e-mail)
- IA: API da Anthropic (padrão `claude-haiku-5-5`, variável `MODEL`)
- Limite de uso: Cloudflare KV (`RATE_KV`)

> ⚠️ `public/demo-shop.json` é uma barbearia de **EXEMPLO** (cortes, planos e preços inventados), usada só em dev local quando o Supabase não está configurado. Em produção os dados vêm do Supabase (tabela `shops`).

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
