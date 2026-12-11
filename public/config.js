// Configuração pública do front. A anon key do Supabase é pública por design.
// NUNCA coloque a chave da Anthropic aqui.
window.APP_CONFIG = {
  BRAND: "Bomraro IA",
  SUPABASE_URL: "", // ex.: "https://xxxx.supabase.co"
  SUPABASE_ANON_KEY: "",
  // Preço exibido na landing e na página de análise.
  PRICE_ANALISE: "R$ 19,90",
  // Link de pagamento (ex.: link do Mercado Pago com Pix e cartão). Vazio = botão não aparece.
  CHECKOUT_URL: "",
};
