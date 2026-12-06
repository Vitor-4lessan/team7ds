// /vincular codigo:XXXXXXXX — o ID do Discord vem SEMPRE da interação assinada pelo Discord (interaction.user.id).
import type { BotApiV2 } from "./client.ts";

const CODE = /^[A-HJ-NP-Z2-9]{8}$/;

export async function handleLink(api: BotApiV2, userId: string, raw: string): Promise<string> {
  const code = raw.trim().toUpperCase();
  if (!CODE.test(code)) return "Código inválido. Gere um novo código na sua página do site (8 letras e números).";
  const r = await api.completeLink(code, userId);
  if (r.ok) return "✅ Discord vinculado! Seus cargos serão ajustados em instantes.";
  if (r.status === 429) return "Muitas tentativas. Aguarde um pouco e gere um novo código no site.";
  if (r.status === 409) return "Este Discord já está vinculado a uma conta (ou o código acabou de ser usado).";
  if (r.status === 400) return "Código inválido ou expirado. Gere um novo código no site.";
  if (r.status === 403) return "A integração está indisponível no momento. Avise a equipe.";
  return "Não consegui falar com o site agora. Tente novamente em alguns minutos.";
}
