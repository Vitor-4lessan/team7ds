// Endereço público do site e o que os buscadores podem indexar. É a ÚNICA fonte para o código; index.html, public/robots.txt e
// public/sitemap.xml repetem o endereço e são conferidos por teste (worker/test-node/seo.test.ts). Para trocar o endereço
// (por exemplo, se o `pages.dev` ganhar um sufixo): `node scripts/set-site-url.mjs https://novo-endereco.pages.dev`.
export const SITE_URL = "https://team7ds.pages.dev";
export const SITE_NAME = "7DS E-SPORTS";

/** Descrição padrão (telas sem página própria na busca). */
export const DEFAULT_DESCRIPTION =
  "7DS E-SPORTS: clã brasileiro de Blood Strike para jogadores casuais e competitivos. Conheça as regras e veja como entrar.";

/**
 * Únicas rotas que entram nos buscadores (e no sitemap), com a descrição de cada uma (50 a 160 caracteres).
 * Toda outra rota (login, painel, gestão, página inexistente) recebe `noindex`.
 */
export const INDEXABLE: Readonly<Record<string, string>> = {
  "/": DEFAULT_DESCRIPTION,
  "/recrutamento":
    "Cadastro de recrutamento do clã 7DS E-SPORTS (Blood Strike): preencha o formulário, acompanhe a análise e o teste de avaliação.",
  "/privacidade":
    "Política de Privacidade do 7DS E-SPORTS: quais dados o site coleta, para que servem, com quem passam e como pedir correção ou exclusão.",
  "/termos":
    "Termos de Uso do site do 7DS E-SPORTS: cadastro, conta, conduta e o que esperar do processo de entrada no clã.",
  "/contato":
    "Fale com a equipe do 7DS E-SPORTS: redes sociais do clã, contato do fundador e como pedir correção ou exclusão de dados.",
};
