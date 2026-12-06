// Textos das páginas institucionais (Privacidade e Termos). Descrevem o que o sistema REALMENTE faz hoje — se o código mudar
// (novo dado coletado, novo serviço, novo prazo), este arquivo precisa mudar junto. Não são aconselhamento jurídico: a equipe
// deve revisar os textos antes de publicar.

/** Data (AAAA-MM-DD) da última revisão dos textos; aparece no topo de cada página. */
export const LEGAL_UPDATED = "2026-12-04";

export type LegalBlock = { p: string } | { ul: readonly string[] };

export interface LegalSection {
  id: string;
  title: string;
  blocks: readonly LegalBlock[];
}

export interface LegalDoc {
  title: string;
  kicker: string;
  lead: string;
  sections: readonly LegalSection[];
}

export const PRIVACY: LegalDoc = {
  title: "Política de Privacidade",
  kicker: "PRIVACIDADE",
  lead: "Quais dados o site do 7DS E-SPORTS coleta, para que servem, com quem passam e como você pode pedir correção ou exclusão. Texto direto, sem juridiquês.",
  sections: [
    {
      id: "quem-somos",
      title: "Quem somos",
      blocks: [
        {
          p: "O 7DS E-SPORTS é um clã brasileiro de Blood Strike. Este site é mantido pela equipe de gestão do clã e serve para receber cadastros de recrutamento, acompanhar o teste de avaliação e organizar os membros.",
        },
        { p: "Os dados que você informa aqui são tratados pela equipe do clã, apenas para esse fim." },
      ],
    },
    {
      id: "dados-que-pedimos",
      title: "Dados que você nos informa",
      blocks: [
        { p: "No cadastro de recrutamento pedimos:" },
        {
          ul: [
            "nome e idade (a idade mínima é de 16 anos);",
            "plataforma em que joga (PC, celular ou ambos);",
            "nick e UID do Blood Strike;",
            "contatos conforme a plataforma de comunicação escolhida: nome de exibição e usuário do Discord e/ou nome e número do WhatsApp;",
            "uma senha pessoal para entrar no site (veja “Segurança”).",
          ],
        },
        {
          p: "Não pedimos CPF, endereço, documentos, e-mail nem qualquer dado de pagamento. Pedimos só o necessário para analisar seu cadastro e falar com você.",
        },
      ],
    },
    {
      id: "dados-gerados",
      title: "Dados gerados durante o processo",
      blocks: [
        {
          ul: [
            "andamento do cadastro (em análise, na fila, aprovado, reprovado etc.) e resultado do teste de avaliação, com a observação da equipe, quando houver;",
            "divisão, cargo e pontuação dentro do clã, depois que você entra;",
            "confirmações de integração (entrou no Discord, no WhatsApp, no clã e aplicou a tag);",
            "histórico de acontecimentos do seu cadastro (quem fez o quê e quando);",
            "se você usar o bot do clã no Discord, o vínculo entre a sua conta do site e a sua conta do Discord.",
          ],
        },
      ],
    },
    {
      id: "como-usamos",
      title: "Para que usamos seus dados",
      blocks: [
        {
          ul: [
            "analisar o cadastro, organizar a fila e marcar o teste de avaliação;",
            "integrar você às comunidades do clã e manter membros, divisões e cargos organizados;",
            "avisar você sobre o andamento, pelo site ou pelo contato que você informou;",
            "proteger o site contra abuso, como excesso de tentativas de entrada e cadastros repetidos.",
          ],
        },
        { p: "Não vendemos seus dados, não os usamos para publicidade e não fazemos perfis de comportamento." },
      ],
    },
    {
      id: "cookies",
      title: "Cookies e armazenamento no navegador",
      blocks: [
        {
          p: "Usamos um único cookie, de sessão, indispensável para manter você conectado. Ele não é legível por scripts da página, só é enviado ao nosso site e expira sozinho (por inatividade ou no máximo em 30 dias).",
        },
        {
          p: "Guardamos no seu navegador apenas duas preferências de aparência: o tema (claro, escuro ou do sistema) e a opção de reduzir animações.",
        },
        {
          p: "Não usamos cookies de publicidade, ferramentas de análise de audiência nem rastreadores de terceiros. As fontes e os arquivos do site são servidos por nós mesmos.",
        },
      ],
    },
    {
      id: "endereco-ip",
      title: "Endereço de IP",
      blocks: [
        {
          p: "Para limitar tentativas abusivas de entrada e de cadastro, o servidor transforma o seu IP em um código irreversível (hash com chave secreta) e usa esse código apenas para contar tentativas. O IP em si não é guardado no cadastro.",
        },
      ],
    },
    {
      id: "com-quem-compartilhamos",
      title: "Com quem os dados passam",
      blocks: [
        { p: "Usamos poucos serviços para o site funcionar. Cada um recebe só o que precisa:" },
        {
          ul: [
            "Cloudflare: hospeda o site e guarda o banco de dados do sistema;",
            "Google Planilhas: a equipe mantém uma planilha de gestão, espelho do sistema, com ID interno, data do cadastro, UID, nick, contatos informados (usuário/exibição do Discord, nome/número do WhatsApp), idade, dispositivo, situação, estado, cargo e divisão. Ela é restrita à equipe;",
            "Discord e WhatsApp: são as comunidades do clã. O bot do Discord usa o seu identificador do Discord apenas para vincular a conta e aplicar cargos; esse identificador não vai para a planilha nem aparece em páginas públicas.",
          ],
        },
        {
          p: "Não compartilhamos seus dados com anunciantes. Podemos divulgar informações se uma obrigação legal exigir.",
        },
      ],
    },
    {
      id: "quem-acessa",
      title: "Quem acessa seus dados",
      blocks: [
        {
          p: "Somente a equipe de gestão do clã, e cada pessoa vê apenas o que o seu nível de permissão permite. As ações da equipe sobre cadastros ficam registradas no histórico.",
        },
        {
          p: "Os outros membros e visitantes não têm acesso aos seus dados. A página inicial é pública e não mostra nenhum dado de membros.",
        },
      ],
    },
    {
      id: "por-quanto-tempo",
      title: "Por quanto tempo guardamos",
      blocks: [
        {
          ul: [
            "sessões vencidas, contadores de tentativas de entrada e filas técnicas de envio são apagados automaticamente, em rotina diária;",
            "avisos já resolvidos são apagados depois de 90 dias;",
            "cadastro, resultado do teste e histórico de acontecimentos ficam enquanto forem necessários à gestão do clã. Você pode pedir correção ou exclusão (veja “Seus direitos”).",
          ],
        },
      ],
    },
    {
      id: "seguranca",
      title: "Segurança",
      blocks: [
        {
          ul: [
            "o site só funciona por conexão criptografada (HTTPS);",
            "sua senha não é enviada nem guardada em texto: o navegador a transforma em um código antes do envio e o servidor guarda apenas uma versão protegida, que nem a equipe consegue ler;",
            "há limite de tentativas de entrada e de cadastro;",
            "o acesso da equipe é por permissão e fica registrado;",
            "a equipe nunca pede a sua senha. Desconfie de quem pedir.",
          ],
        },
        {
          p: "Nenhum sistema é totalmente imune a falhas. Se encontrar algo errado ou suspeitar de uso indevido da sua conta, avise a equipe pela página de Contato.",
        },
      ],
    },
    {
      id: "seus-direitos",
      title: "Seus direitos",
      blocks: [
        {
          p: "Pela Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018), você pode pedir à equipe:",
        },
        {
          ul: [
            "confirmação de que tratamos seus dados e acesso a eles;",
            "correção de dados incompletos, errados ou desatualizados;",
            "eliminação dos dados que não sejam mais necessários, ou a anonimização deles;",
            "informação sobre com quem os dados foram compartilhados;",
            "retirada do seu consentimento, quando o tratamento depender dele.",
          ],
        },
        {
          p: "Para fazer um pedido, use os canais da página de Contato e informe o seu nick e o UID do Blood Strike, para a equipe localizar o seu cadastro. Se tiver sido aprovado, o pedido também pode ser feito dentro das comunidades do clã.",
        },
      ],
    },
    {
      id: "menores",
      title: "Jovens de 16 e 17 anos",
      blocks: [
        {
          p: "A idade mínima para se cadastrar é de 16 anos. Quem tem 16 ou 17 anos deve ter ciência de um responsável sobre o cadastro e sobre os dados informados.",
        },
      ],
    },
    {
      id: "mudancas",
      title: "Mudanças nesta política",
      blocks: [
        {
          p: "Se mudarmos algo importante, como um novo tipo de dado ou um novo serviço, atualizamos esta página e a data no topo.",
        },
      ],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: "Termos de Uso",
  kicker: "TERMOS",
  lead: "As regras de uso do site do 7DS E-SPORTS: cadastro, conta, conduta e o que esperar do processo de entrada no clã.",
  sections: [
    {
      id: "aceite",
      title: "Aceite",
      blocks: [
        {
          p: "Ao usar este site ou enviar um cadastro, você declara que leu e concorda com estes Termos, com a Política de Privacidade e com as Regras do clã. Se não concordar, não envie o cadastro.",
        },
      ],
    },
    {
      id: "o-que-e",
      title: "O que é este site",
      blocks: [
        {
          p: "É a ferramenta do clã para receber cadastros de recrutamento, acompanhar o teste de avaliação e organizar os membros. O 7DS E-SPORTS é uma comunidade independente de jogadores e não tem ligação com a desenvolvedora do Blood Strike. Nomes e marcas do jogo pertencem aos seus titulares.",
        },
      ],
    },
    {
      id: "cadastro",
      title: "Cadastro",
      blocks: [
        {
          ul: [
            "é preciso ter 16 anos ou mais;",
            "os dados informados devem ser verdadeiros e seus: nick, UID, contatos e idade;",
            "cada jogador tem um cadastro, identificado pelo UID do Blood Strike;",
            "o recrutamento pode ser aberto ou fechado a qualquer momento, a critério da equipe.",
          ],
        },
        { p: "Enviar o cadastro não garante aprovação." },
      ],
    },
    {
      id: "processo",
      title: "Análise e teste de avaliação",
      blocks: [
        {
          p: "A equipe confere o cadastro. Se ele for aprovado, você entra na fila e recebe uma vaga para o teste de avaliação. Passando no teste, você entra nas comunidades do clã e a equipe confirma a integração. Os critérios e a decisão final são da equipe.",
        },
      ],
    },
    {
      id: "conta",
      title: "Sua conta",
      blocks: [
        {
          ul: [
            "você entra com o seu UID e a senha que criou. Guarde a senha e não a compartilhe;",
            "a equipe nunca pede a sua senha;",
            "você é responsável pelo que for feito com a sua conta. Se achar que alguém a usou, avise a equipe.",
          ],
        },
      ],
    },
    {
      id: "uso-aceitavel",
      title: "Uso aceitável",
      blocks: [
        { p: "É proibido:" },
        {
          ul: [
            "informar dados falsos ou de outra pessoa;",
            "tentar acessar contas, áreas ou dados que não são seus, ou burlar limites e proteções do site;",
            "usar robôs, scripts ou qualquer automação para enviar cadastros ou tentar entrar em contas;",
            "sobrecarregar, atacar ou tentar interromper o site;",
            "usar o site para assediar, ofender ou expor outras pessoas.",
          ],
        },
      ],
    },
    {
      id: "conduta",
      title: "Conduta e remoção",
      blocks: [
        {
          p: "Quem entra no clã segue as Regras do clã em todos os ambientes. Descumprir as regras ou estes Termos pode levar a advertência, remoção do clã, bloqueio da conta ou recusa de novos cadastros.",
        },
      ],
    },
    {
      id: "disponibilidade",
      title: "Disponibilidade",
      blocks: [
        {
          p: "O site é mantido por voluntários, com serviços gratuitos, e é oferecido como está. Pode ficar fora do ar para manutenção ou por falhas dos serviços que o sustentam. Funcionalidades podem mudar ou ser retiradas.",
        },
      ],
    },
    {
      id: "responsabilidade",
      title: "Limites de responsabilidade",
      blocks: [
        {
          p: "A equipe se esforça para manter o site correto e seguro, mas não garante que ele funcione sem interrupções ou erros, nem responde por problemas causados por serviços de terceiros, pelo seu equipamento ou por uso indevido da sua conta.",
        },
      ],
    },
    {
      id: "mudancas",
      title: "Mudanças e lei aplicável",
      blocks: [
        {
          p: "Podemos atualizar estes Termos; a data no topo da página mostra a última revisão. Continuar usando o site depois da mudança significa concordar com ela. Estes Termos seguem as leis do Brasil.",
        },
      ],
    },
  ],
};
