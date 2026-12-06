// Textos oficiais do clã: cópia do README.md (apêndice A do guia). A fonte da verdade é o README;
// toda mudança de identidade, pilar, regra ou link feita lá precisa ser replicada AQUI, à mão.

export const CLAN = {
  brand: "7DS E-SPORTS",
  community: "Seven Deadly Sins 『7DS』",
  tag: "『7DS』",
  game: "Blood Strike (BR)",
  /** ID do CLÃ dentro do jogo (não é o UID de um jogador). */
  clanId: "568353",
  motto: "Ordem no Caos — Não somos caóticos, somos precisos.",
  kicker: "SEVEN DEADLY SINS · BLOOD STRIKE · CLÃ BRASIL",
  pillars: ["Disciplina", "Organização", "Evolução em Conjunto"],
} as const;

/** Apresentação do herói: os pilares e os dois perfis (casual e competitivo) entram aqui, em texto corrido. */
export const INTRO =
  "O 7DS E-SPORTS é um clã brasileiro de Blood Strike que une jogadores casuais e competitivos numa comunidade organizada e respeitosa. Nossa base é disciplina, organização e evolução em conjunto: o espaço casual é para convivência, diversão e integração; o competitivo, para treinos, ranqueadas e evolução técnica — os dois na mesma estrutura.";

export interface Rule {
  n: number;
  title: string;
  /** Texto integral do README (exibido nos cartões de regras da página inicial). */
  text: string;
  /** Resumo de uma linha (cartões da home). */
}

export const RULES: readonly Rule[] = [
  {
    n: 1,
    title: "Respeito acima de tudo",
    text: "Trate todos os membros com educação, independentemente de nível ou habilidade.",
  },
  {
    n: 2,
    title: "Conteúdo inapropriado",
    text: "Proibido material ofensivo, +18, discursos de ódio, política ou religião.",
  },
  {
    n: 3,
    title: "Sem Spam",
    text: "Evite flood, mensagens repetitivas, links irrelevantes e divulgação sem autorização.",
  },
  {
    n: 4,
    title: "Privacidade e Segurança",
    text: "Não compartilhe dados pessoais de outros membros. Nunca solicite senhas ou contas.",
  },
  {
    n: 5,
    title: "Tag Obrigatória",
    text: "A tag oficial 『7DS』 deve ser utilizada conforme as orientações.",
  },
  {
    n: 6,
    title: "Prioridade nos Squads",
    text: "Sempre que possível, jogue com membros do clã para fortalecer a integração.",
  },
  {
    n: 7,
    title: "Participação Ativa",
    text: "Participe das atividades. Membros ausentes por muito tempo sem aviso prévio poderão ser removidos.",
  },
  {
    n: 8,
    title: "Zero Toxicidade",
    text: "Brigas, provocações excessivas, deboche e humilhação não serão tolerados.",
  },
  {
    n: 9,
    title: "Organização dos Canais",
    text: "Respeite o tema de cada grupo, sala ou canal da comunidade.",
  },
  {
    n: 10,
    title: "Eventos e Campeonatos",
    text: "Fique atento aos torneios e salas personalizadas. A participação é opcional, porém valorizada.",
  },
];

/** "Como entrar": quatro etapas, sem prazos. */
export const STEPS: ReadonlyArray<{ n: string; title: string; text: string }> = [
  { n: "01", title: "Cadastro", text: "Preencha o formulário de recrutamento." },
  { n: "02", title: "Análise da equipe", text: "A equipe confere os dados do seu cadastro." },
  {
    n: "03",
    title: "Teste de avaliação",
    text: "Aprovado o cadastro, você entra na fila e recebe uma vaga para o teste.",
  },
  { n: "04", title: "Integração", text: "Passando no teste, você entra nas comunidades do clã e a equipe confirma." },
];

export const NO_GUARANTEE = "Enviar o cadastro não garante aprovação.";

/** Únicas redes exibidas publicamente. Discord e WhatsApp nunca aparecem em páginas públicas. */
export const SOCIAL_LINKS: ReadonlyArray<{ id: string; name: string; handle: string; note: string; href: string }> = [
  {
    id: "tiktok",
    name: "TikTok",
    handle: "@team_7.d.s",
    note: "Clips · Highlights · Evolução",
    href: "https://tiktok.com/@team_7.d.s/",
  },
  {
    id: "instagram",
    name: "Instagram",
    handle: "@team_7.d.s",
    note: "Clips · Highlights · Evolução",
    href: "https://instagram.com/team_7.d.s/",
  },
];

/** Contato pessoal público do fundador do clã e desenvolvedor do site (só aparece na página Contato). */
export const FOUNDER = {
  name: "Lonely.exe",
  roles: "Fundador do clã · Desenvolvedor do site",
  handle: "@lonely.exe",
  href: "https://www.instagram.com/lonely.exe",
} as const;
