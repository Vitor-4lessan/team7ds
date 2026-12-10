# 7DS E-SPORTS — Especificação Funcional

> **Papel deste documento:** descrever, em linguagem comum, **o que a aplicação faz** — o site, o bot do Discord e a planilha do Google — e **quem pode fazer o quê**. Aqui não há tecnologia, endereço de API, nome de tabela ou código. Os detalhes de como cada regra é cumprida estão em `arquitetura_backend_team7ds.md`; o que a pessoa vê na tela, em `arquitetura_frontend_team7ds.md` e `guia_completo_design_frontend_team7ds.md`. A identidade e as regras do clã estão no `README.md`.
>
> **Como ler as referências:** "BACK §8" = `arquitetura_backend_team7ds.md`, seção 8; "FRONT §3" = `arquitetura_frontend_team7ds.md`, seção 3; e assim por diante.

---

## 1. Finalidade

A aplicação organiza **todo o caminho de quem quer entrar no clã e a gestão de quem já está nele**:

1. a pessoa se **cadastra** no site;
2. a equipe **analisa** o cadastro;
3. quem passa faz um **teste de avaliação** (num grupo de WhatsApp ou num canal do Discord), numa **fila justa**, com **vagas** controladas;
4. quem passa no teste **entra numa divisão** e vira membro;
5. a equipe confirma a **integração** nas comunidades do clã;
6. a liderança acompanha **membros, divisões, permissões, banimentos e histórico**;
7. o **bot do Discord** mantém os cargos e as mensagens do servidor de acordo com o que o site diz;
8. uma **planilha do Google** recebe uma cópia organizada dos dados, para consulta e relatórios.

**Princípios que valem para tudo:**

- **O site é a fonte oficial.** O Discord e a planilha seguem o site; nada que for alterado lá volta para cá.
- **Decisão sempre humana.** Aprovar cadastro, aprovar ou reprovar no teste, banir: nada disso acontece sozinho. A automação cuida de filas, vagas, cargos e avisos.
- **Tudo é registrado.** Cada acontecimento relevante vira uma linha no histórico, com quem fez e quando; o histórico nunca é apagado.
- **Cada pessoa vê só o que precisa.** Quem não tem poder para algo não vê o botão nem a tela (e, mesmo que tentasse, o sistema recusa).
- **Nada é dado como feito antes da confirmação.** Se algo falhar, a tela diz que **nada foi confirmado**.

---

## 2. Pessoas e cargos

| Quem | O que é | O que pode |
| :-- | :-- | :-- |
| **Visitante** | Quem abriu o site sem entrar | Ler a página inicial (clã, regras, como entrar, redes sociais), as páginas **Privacidade**, **Termos de uso** e **Contato**, ver se o recrutamento está aberto, cadastrar-se (se aberto) e entrar |
| **Candidato** | Tem conta, ainda não é membro | Acompanhar o próprio processo, escolher plataforma do teste, receber a vaga, avisar que entrou, vincular o Discord |
| **Membro** | Passou no teste e foi alocado numa divisão | Tudo do candidato + ver a divisão e os links das comunidades |
| **Subadministrador (Subadmin)** | Membro designado como líder **de uma divisão** (até 2 por divisão) | Só o que o Fundador liberar, **só na própria divisão** |
| **Administrador** | Membro com cargo de Administrador | Só o que o Fundador liberar, **em todo o clã** |
| **Fundador** | A pessoa dona do clã no sistema; **existe uma só** | Tudo, mais as telas exclusivas (Permissões e Configurações) |

Regras importantes:

- **Um cargo novo nasce sem nenhum poder.** O Administrador e o Subadmin só passam a poder algo quando o Fundador liga cada permissão (seção 13).
- **Só quem é membro ATIVO tem poderes.** Se a pessoa ficar inativa ou for banida, perde todos os poderes na hora (as configurações dela são guardadas, não apagadas).
- **O Fundador não pode ser inativado, banido nem ter o cargo trocado** pelo site.
- **Subadmin não é um cargo à parte no site:** é uma *designação por divisão*. A mesma pessoa pode ser líder de mais de uma divisão, com permissões diferentes em cada.
- Um **Administrador não age sobre outro Administrador** (inativar, banir, etc.); isso é do Fundador. Um **Subadmin nunca age sobre Administrador nem Fundador**.

Todo cadastro recebe um **código público** no formato `7DS-C0001` (aparece nas telas, no histórico e na planilha). O código **não serve para entrar** e não revela nada: é só uma etiqueta para a equipe se entender.

---

## 3. Conta e acesso

**A conta nasce junto com o cadastro.** Não existe "criar conta" separado: ao enviar o formulário de recrutamento, a pessoa já fica com conta e já entra no site.

- **Como entrar:** com o **UID do Blood Strike** (8 a 12 dígitos) e a **senha** escolhida no cadastro.
- **Senha:** de 8 a 128 caracteres, com pelo menos **uma letra e um número**. A senha **nunca sai do aparelho** da pessoa e **ninguém da equipe consegue vê-la** (BACK §7).
- **Esqueci a senha:** não há recuperação automática. O **Fundador apaga a conta** e a pessoa se cadastra de novo (se o recrutamento estiver aberto).
- **Proteção contra tentativas:** muitas senhas erradas seguidas bloqueiam o acesso por alguns minutos, e a tela avisa quanto falta. Entrar com a senha certa não conta como erro.
- **Duração do acesso sem precisar entrar de novo:** jogadores ficam entrados por até 30 dias (ou 7 dias sem uso); quem tem poderes de gestão, por até 7 dias (ou 12 horas sem uso). Passado o prazo, a tela leva ao login e depois **volta para onde a pessoa estava**.
- **Sair:** encerra o acesso neste aparelho.
- **Pessoa banida:** ao entrar (ou na próxima ação) recebe "Acesso bloqueado. Procure a equipe do clã." e perde todos os acessos abertos.
- **Menu do cabeçalho:** o visitante vê só *Início* e *Recrutamento* (Cadastrar e Entrar ficam na própria página de recrutamento). Quem entrou vê *Início*, *Meu processo* e *Perfil* e, se tiver algum poder de gestão, também *Gestão*. O rodapé leva a Privacidade, Termos de uso e Contato.
- **Tema e animações:** a pessoa escolhe **Claro, Escuro ou Sistema**. As animações do site (fundo, cursor, rolagem suave, transições) vêm **ligadas** para todo mundo, mesmo que o aparelho peça menos movimento; quem preferir escolhe **Reduzir animações** no menu de tema. Tema e animações são as únicas preferências guardadas no aparelho.
- **Buscadores e prévia de links:** só as cinco páginas públicas (*Início*, *Recrutamento*, *Privacidade*, *Termos* e *Contato*) podem aparecer no Google e no Bing; *login*, *Meu processo*, *Perfil* e *Gestão* ficam fora dos resultados. Ao colar o endereço do site no WhatsApp, no Discord ou numa rede social, a prévia mostra o título, a descrição e a imagem do clã (a da página inicial, qualquer que seja a página colada).
- **Instalar como aplicativo:** o site pode ser instalado na tela inicial (computador, Android e iPhone), abre direto no painel e abre em janela própria; é o que permite receber notificações no iPhone (seção 16.1).
- **Se algo der errado numa tela:** em vez de uma página em branco, o site mostra "Algo deu errado" (ou "O site foi atualizado", quando saiu uma versão nova com a aba aberta), com os botões **Recarregar a página** e **Ir para o início**; nenhum detalhe interno é exibido.

---

### 3.1 Contatos da conta (Discord e WhatsApp)

No cadastro a pessoa escolhe **Discord ou WhatsApp** (ao menos um). Depois de **aprovada e dentro do clã** (aprovada na avaliação ou admitida direto), ela pode, no **Perfil › Contatos**, **passar a usar também o outro canal**: informa os **dois campos** do contato novo e **confirma com a senha** (no máximo 5 tentativas por hora). O site **não troca** um contato já informado. Quem informa o Discord ganha o **código de vínculo** no mesmo Perfil (o bloco de vínculo só aparece quando há Discord informado).

**Troca de Discord:** a pessoa avisa a administração (**Fundador, Administrador com a permissão de marcações de membro ou Subadmin da divisão dela**, com a permissão correspondente). Quem atende abre *Gestão › Membros › Ações › Trocar Discord*, grava o novo Discord e o site **desfaz o vínculo antigo** (o bot remove os cargos internos), invalida códigos abertos e deixa a pessoa **gerar um novo código** no Perfil. Subadmin só age sobre membros da **própria divisão**; o Discord de um Administrador só o Fundador troca; o do Fundador não se troca. A planilha acompanha a mudança.

## 4. Cadastro de recrutamento

Só funciona **com o recrutamento aberto**. Com ele fechado, a página explica e não mostra o formulário.

**O que a pessoa informa:**

| Campo | Regra |
| :-- | :-- |
| Nome | 2 a 60 caracteres |
| Idade | número inteiro de **16 a 99** |
| Plataforma de jogo | Computador (PC), Mobile ou Ambos |
| Nick no jogo | 3 a 12 caracteres |
| UID do Blood Strike | só números, **8 a 12 dígitos**; cada UID só pode ter **um** cadastro |
| Contatos | **pelo menos um** dos dois blocos abaixo (pode preencher os dois) |
| — WhatsApp | nome do WhatsApp (2–60) e número com DDD (10 a 15 dígitos) |
| — Discord | nome de exibição e usuário (2 a 32 caracteres cada) |
| Senha e confirmação | regras da seção 3; as duas precisam ser iguais |

**Como a plataforma de contato é definida:** a pessoa não escolhe "WhatsApp, Discord ou ambos": isso é **deduzido dos blocos preenchidos**. Só WhatsApp → WhatsApp; só Discord → Discord; os dois → Ambos. Um bloco **parcialmente** preenchido é erro (a tela aponta o campo que falta).

**Cuidados do formulário:**

- Os erros aparecem **junto do campo** e o envio só acontece com tudo certo.
- Texto com caracteres invisíveis ou que invertem a leitura é recusado (evita se passar por outro nick).
- Há um campo escondido, que humanos não veem; se vier preenchido, o cadastro é tratado como robô.
- Existe um **limite de cadastros por hora por rede**; passando dele, a tela pede para tentar mais tarde.
- UID repetido: "Este UID já tem cadastro."
- Se algo falhar no meio do caminho, a tela diz que nada foi confirmado e a pessoa pode tentar de novo.

**Idade mínima:** 16 anos; quem tem 16 ou 17 deve ter ciência de um responsável (texto na Política de Privacidade, seção 19).

**Ao enviar com sucesso:** a pessoa entra no site, vê a confirmação ("Cadastro recebido com sucesso! Aguarde enquanto a equipe verifica suas informações…") e a equipe é avisada: uma **notificação** no site (seção 16) e uma **mensagem no canal da equipe no Discord** (seção 14).

---

## 5. Acompanhar o processo ("Meu processo")

É a tela principal de quem tem conta. Mostra, de cima para baixo:

1. **Próximo passo**, em uma frase (por exemplo: "Aguarde a equipe verificar seu cadastro", "Você está na fila de WhatsApp, na posição 3", "Entre pelo convite abaixo e aguarde a equipe conduzir o teste").
2. **Situação em cinco etiquetas:** Cadastro (pendente, aprovado, reprovado) · Avaliação (escolher plataforma, aguardando vaga, em avaliação, aprovado, reprovado, ausente) · Membro (não é membro, ativo, inativo, banido) · Divisão · Integração (não se aplica, pendente, confirmada).
3. **Painel da avaliação**, quando existe (seção 8).
4. **Comunidades do clã**, para quem já passou no teste: botões para entrar no Discord e/ou no WhatsApp, conforme o contato informado no cadastro.
5. **Vínculo do Discord** (seção 14).
6. **Linha do tempo** com tudo o que aconteceu com a pessoa. O que é novo desde a última visita aparece com destaque "NOVO" e é marcado como visto ao abrir a tela.

Há um botão **Atualizar**. A tela também se atualiza ao voltar para a aba. Quem espera na fila vê a **posição** mudar.

A tela **Perfil** reúne cinco blocos: **Identidade** e **Situação no clã** (somente leitura; para corrigir dados, a pessoa fala com a equipe), **Contatos** (seção 3.1), **Discord** (o código de vínculo, só aparece se houver Discord informado) e **Notificações no aparelho** (seção 16.1).

---

## 6. Abrir e pausar o recrutamento

- O recrutamento **começa fechado**.
- Quem tem a permissão (o Fundador, ou Administrador autorizado) abre e pausa no **Resumo**.
- **Pausar** só impede **novos cadastros**. Quem já se cadastrou continua acompanhando o processo normalmente.
- A página inicial mostra o estado ao visitante: com recrutamento aberto, o botão principal é **ENTRE AGORA**; fechado, aparece "Recrutamento fechado no momento." Se o site não conseguir saber, diz isso e oferece "Tentar de novo" (nunca presume que está aberto).
- Cada abertura e pausa fica no histórico.

---

## 7. Decidir o cadastro

Na tela **Inscrições**, a equipe com permissão vê os cadastros e filtra por: *Cadastros pendentes · Aguardando resultado · Na fila · Todos*, com busca por nick, UID ou código. Abrindo um cadastro, vê os dados (conforme a seção 19), a situação e o histórico da pessoa.

Três decisões, sempre com **anotação opcional** (até 500 caracteres):

- **Aprovar:** libera a avaliação. **Não** aprova o teste e **não** cria o membro; apenas cria a primeira tentativa (seção 8).
- **Reprovar:** encerra o cadastro; a pessoa vê "Seu cadastro não foi aprovado."
- **Reabrir:** devolve um cadastro reprovado para "pendente", para ser analisado de novo.

Se duas pessoas da equipe decidirem o mesmo cadastro ao mesmo tempo, só a primeira vale; a segunda vê "Este registro mudou" e a tela se atualiza.

---

## 8. A avaliação (teste)

### 8.1 Em que plataforma o teste acontece

- Cadastro só com **WhatsApp** → o teste é no WhatsApp; só com **Discord** → no Discord.
- Cadastro com **os dois** → a pessoa **escolhe** (uma só) na tela "Meu processo".

### 8.2 A fila

Cada plataforma tem a sua **fila única**, por **ordem de chegada** (primeiro a entrar, primeiro a ser chamado). A pessoa vê a própria **posição**. Se o Fundador pausar o encaminhamento de uma plataforma, quem está nela **continua na fila**, só não recebe vaga até a retomada.

### 8.3 As vagas

Cada plataforma tem **5 vagas fixas** (no WhatsApp, "Grupos de Avaliação"; no Discord, "Avaliação Discord"). Cada vaga tem **nome, link de convite, ordem e liga/desliga**, e ocupa **uma pessoa por vez**. Uma vaga só é entregue se estiver **ligada, livre e com link**.

Ciclo de uma vaga: **Disponível → Ocupada** (quando alguém é encaminhado) → **Aguardando liberação** (depois do resultado) → **Disponível** (quando a equipe confirma que o grupo/canal está pronto de novo).

O encaminhamento é **automático**: sempre que uma vaga fica livre e há gente na fila, o primeiro da fila recebe a vaga. Se a fila está parada, a tela da equipe explica o motivo (encaminhamento pausado, ou vagas livres sem link). Uma vaga ligada e livre que ainda **não tem link de convite** aparece com o aviso **"Sem link de convite"**; enquanto nenhuma vaga livre tiver link, a tela da equipe avisa que a fila está parada por esse motivo, e o candidato lê que o convite aparece sozinho assim que houver vaga com link.

### 8.4 Convite e "Já entrei"

Ao receber a vaga, a pessoa vê o **nome da vaga** e o botão **Abrir convite** (o link só é mostrado a quem está com aquela vaga). Depois de entrar no grupo/canal, ela clica **Já entrei**; a equipe passa a ver "Já entrei ✓" na tela de Avaliações. Esse clique é só um aviso: não muda a situação do teste.

### 8.5 O resultado

Quem tem permissão registra **Aprovado, Reprovado ou Ausente** para quem está em avaliação (com anotação opcional). A vaga vai para "Aguardando liberação" e a equipe é avisada para liberá-la.

- **Aprovado** → a pessoa é **alocada numa divisão automaticamente** e vira **membro ativo** (seção 9). Se não houver divisão disponível, ela **não vira membro ainda**: fica numa **fila de espera por divisão** e a equipe é avisada.
- **Reprovado ou Ausente** → a pessoa pode tentar de novo **se a equipe autorizar** (8.6).

### 8.6 Nova tentativa

Depois de reprovado ou ausente, a pessoa **não** volta sozinha à fila. A equipe com permissão clica em **Autorizar nova tentativa**; começa então a tentativa seguinte (nº 2, 3…), que entra na fila de novo (ou pede a escolha de plataforma, se o contato for "Ambos"). Só é possível enquanto a pessoa não for membro e não tiver tentativa em andamento.

---

## 9. Entrada no clã: membro, divisão e integração

Quando alguém é aprovado no teste **e** recebe uma divisão, acontece tudo junto, de uma vez:

- vira **membro ativo**, com data de entrada;
- entra na **divisão escolhida pelo sistema** (seção 10);
- fica com **integração pendente**;
- o Discord é avisado para ajustar os cargos (seção 14).

A pessoa então vê, em "Meu processo", os botões para entrar nas **comunidades do clã** (Discord e/ou WhatsApp, conforme o contato informado). A **equipe confirma a integração** quando vê que a pessoa entrou de verdade; a etiqueta muda para "Confirmada".

A equipe também mantém **quatro marcações manuais** por membro, que **nunca** são preenchidas automaticamente (nem pelo cadastro, nem pelo vínculo do Discord): **está no clã dentro do jogo · entrou no WhatsApp · entrou no Discord · aplicou a tag `『7DS』` no jogo**.

---

## 10. Divisões

Uma **divisão** é um grupo do clã com **capacidade** (de 1 a 100; o padrão é 30), **líderes** e **membros**.

**Quem faz o quê**

- **Só o Fundador:** criar, renomear e remover divisões; escolher quais recebem gente automaticamente e a **ordem do rodízio**; designar e remover líderes; desativar uma divisão que tem gente.
- **Administrador com permissão:** ajustar a capacidade, ativar/desativar divisões vazias, e alocar/mover membros.
- **Subadmin:** ver a própria divisão e pedir transferência (seção 12).

**Como o sistema escolhe a divisão de quem foi aprovado**

1. Considera só divisões **ativas**, com **recebimento automático ligado** e **com vaga**.
2. Escolhe a que tem **menos membros** (ativos e inativos contam, porque os dois ocupam vaga).
3. Em **empate**, faz **rodízio** na ordem definida pelo Fundador: vai para a próxima depois da última que recebeu alguém.
4. Se **nenhuma** serve, a pessoa entra na **fila de espera por divisão** (por ordem de aprovação) e é alocada sozinha assim que abrir espaço. A equipe recebe aviso "aprovado, sem divisão disponível".

O Fundador pode **desligar a distribuição automática** inteira; então os aprovados esperam até alguém alocar à mão.

**Liderança**

- Até **2 Subadmins por divisão**, designados pelo Fundador.
- Divisão ativa **sem nenhum líder** gera um **aviso** à equipe (não bloqueia nada).
- **Revisão de liderança:** quando uma divisão recebe **15 novas entradas em menos de 7 dias**, o Fundador recebe um aviso: iniciar **7 dias de convivência**, fazer a **votação anônima fora do site** e **registrar os 2 escolhidos** (isso substitui a liderança e encerra o ciclo). O Fundador também pode **rearmar** o aviso, e as entradas anteriores deixam de contar.

**Mover integrantes:** a equipe seleciona pessoas (até 80 por vez) e o destino (ou "sem divisão"). Antes de confirmar há uma **prévia** que mostra se cabe. É **tudo ou nada**: se não couber todo mundo, **ninguém é movido**.

**Desativar uma divisão que tem gente (só o Fundador):** a tela mostra os integrantes e se dá para redistribuir. Duas saídas: **manual** (a pessoa já moveu antes) ou **automática**, que redistribui **todos** para as outras divisões elegíveis, também **tudo ou nada**. Os líderes da divisão são removidos.

**Remover uma divisão** só é possível se estiver **vazia**, **sem líderes (nem ex-líderes)** e **sem histórico de movimentação**. O caminho normal é desativar.

---

## 11. Membros

A tela **Membros** lista quem já é (ou foi) membro, com filtros por **situação** e por **quem está sem divisão**, e busca. O Subadmin só enxerga a **própria divisão**; o Administrador, todas.

- **Situação do membro:** **ativo ↔ inativo**. O inativo **continua ocupando a vaga** da divisão, mas **perde os cargos internos no Discord**. **Banido não é uma opção aqui:** só um pedido de banimento aprovado bane (seção 12).
- **Cargo de Administrador:** só o Fundador dá e tira, e o novo Administrador **começa sem nenhuma permissão**.
- **Marcações e integração:** conforme a seção 9.
- **Ações em quem é da equipe:** regras da seção 2.

---

## 12. Banimento e transferência

**Banimento — sempre em duas etapas, nunca automático**

1. **Pedido:** quem tem permissão (Subadmin na própria divisão, ou Administrador autorizado) abre um pedido com **motivo** (5 a 500 caracteres).
2. **Decisão:** o **Fundador**, ou Administrador com a permissão de decidir pedidos, aprova ou rejeita (anotação opcional). **Ninguém decide o próprio pedido** (o Fundador é a exceção). Só o Fundador bane um Administrador. **O Fundador nunca pode ser banido.**

Ao **aprovar**, tudo acontece junto: a pessoa fica **banida**, sai da divisão, perde cargo de Administrador/Subadmin e permissões, é **desconectada**, sai da fila de espera, e o Discord **remove só os cargos internos** (o cargo geral do servidor permanece: o banimento é do clã, não do servidor). A vaga aberta na divisão é reaproveitada pela fila de espera. Pedidos decididos viram histórico.

**Transferência:** o Subadmin (ou o Administrador) **solicita**; o pedido **não move ninguém**: vira uma **notificação** para quem pode alocar (Fundador ou Administrador com a permissão), que decide e executa em Divisões.

---

## 13. Permissões

**Só o Fundador concede permissões.** Ninguém altera as próprias permissões nem as de outra pessoa da equipe. Tudo começa **desligado**.

**Administradores** — dois níveis que se combinam:

1. **Padrão global:** uma lista de permissões ligadas ou desligadas para **todos** os Administradores.
2. **Exceção individual:** para uma pessoa, cada permissão pode ser **Herdar** (segue o padrão), **Permitir** ou **Negar**; a exceção vence o padrão.

**Subadmins** — permissões por **pessoa e por divisão**: a mesma pessoa pode ter conjuntos diferentes em divisões diferentes.

Algumas permissões são **críticas**: ao ligá-las, a tela pede **confirmação extra** ("Liberar permissão sensível?"). São: decidir pedidos de banimento, ativar/inativar membros, alocar membros em divisões, ativar/desativar divisões e gerir integrações.

**Permissões do Administrador** (os códigos técnicos estão em BACK §8):

| Área | Permissão |
| :-- | :-- |
| Resumo | Ver o Resumo |
| Cadastros | Ver inscrições · Aprovar, recusar e reabrir cadastros |
| Avaliação | Ver avaliações · Registrar resultado · Autorizar nova tentativa · Gerir as vagas (nome, link, ordem, liberar) · Abrir e pausar o recrutamento |
| Membros | Ver membros · Ativar e inativar membros ★ · Marcações e integração · Alocar, mover e transferir membros ★ · Decidir pedidos de banimento ★ |
| Histórico | Ver histórico de pessoas · Ver histórico global (inclui eventos do sistema) |
| Divisões | Ver a gestão de divisões · Ajustar capacidade · Ativar e desativar divisões ★ |
| Integrações | Gerir integrações ★ · Repetir tarefas do Discord · Ver estado do bot · Ver estado da planilha · Reenviar pendências da planilha |
| Notificações | Ver notificações · Resolver notificações |

★ = crítica (pede confirmação extra).

**Permissões do Subadmin** (por divisão): ver os membros · ver detalhes dos membros · ativar/inativar membros · marcações e integração · pedir banimento · ver histórico dos membros · ver histórico da própria divisão · pedir transferência · resolver notificações da divisão.

---

## 14. Discord: vínculo, cargos e mensagens

O Discord é onde o clã conversa; o **bot** é o braço do site lá dentro. Ele **só executa** o que o site manda e **nunca decide**.

### 14.1 Vincular a conta (`/vincular`)

1. Na tela "Meu processo", a pessoa pede um **código** (8 letras e números, sem os confusos como 0/O e 1/I).
2. No servidor, digita **`/vincular codigo: XXXXXXXX`**.
3. O bot confirma e o site passa a saber **qual Discord é de qual conta**. O número do Discord vem do próprio Discord, **nunca digitado** pela pessoa (não dá para se passar por outra).

Regras: o código vale **10 minutos**, só pode ser usado **uma vez**, e há limites por hora (gerar e errar). Um Discord só pode estar ligado a **uma** conta. **Desvincular:** a própria pessoa, confirmando a senha (os cargos internos saem primeiro), ou o Fundador (ex.: troca de conta). Vincular **não** preenche nenhuma marcação (seção 9).

### 14.2 Cargos automáticos

O bot mantém os cargos iguais ao que o site diz, para quem tem a conta vinculada:

| Situação no site | Cargos no Discord |
| :-- | :-- |
| Em avaliação (tentativa ativa) | cargos de **recrutamento** mantidos; sem o cargo geral |
| Membro **ativo** | **geral** (👥 Membros) + **clã** + **da divisão** + **Administradores** (se for) + **liderança da divisão** (se for Subadmin) |
| Membro **inativo**, **banido** ou **aprovado aguardando divisão** | só o **geral** |
| Fora do processo | só o **geral** (restaurado) |

O bot **adiciona o que falta e remove só o que ele gerencia** (clã, administradores, divisões, lideranças, recrutamento); cargos que o servidor usa para outras coisas **não são tocados**.

**Limpeza do recrutamento:** quem fez o teste **pelo Discord**, foi **reprovado ou ficou ausente** e **não era do servidor antes** do recrutamento perde os cargos de recrutamento e é **removido do servidor**, mas **só se não tiver nenhum cargo geral ou interno** (nunca remove quem já é do clã). Se a identidade não estiver confirmada (sem vínculo), **nada é feito sozinho**: a equipe recebe um aviso para conferir à mão.

### 14.3 Mensagens automáticas

| Mensagem | Quando | Onde |
| :-- | :-- | :-- |
| **Boas-vindas ao servidor** | a pessoa ganha o cargo de membro do servidor (os convites públicos já concedem esse cargo; vale também para quem já entra com ele) | canal de boas-vindas do servidor (ID no `discord-ids.json`; texto fixo, sem tela manual) |
| **Boas-vindas ao clã** (2 mensagens) | ganha o cargo de membro da 7DS (aprovado na avaliação ou direto) | **dois canais**: uma mensagem em cada |
| **Boas-vindas à divisão** | ganha o cargo da divisão | chat da divisão |
| **Novo Administrador** | ganha o cargo de Administradores | chat dos Administradores |
| **Novo Subadmin** (2 mensagens) | ganha o cargo de subadmin da divisão | chat da divisão **e** chat dos subadmins |
| **Novo cadastro** | alguém se cadastra | canal da equipe: código, apelido, UID e plataforma de contato (**nunca** nome, idade, WhatsApp ou Discord pessoal) |

As mensagens saem **depois de a pessoa realmente ganhar o cargo** (quem já tinha o cargo não recebe de novo), com uma pequena pausa para o Discord terminar de propagar, e **nunca marcam `@everyone`, `@here` ou cargos**. Cada tipo tem seu **interruptor** (seção 18). Os canais ficam no arquivo de IDs do bot (`discord-ids.json`) e os textos são fixos no próprio bot. O interruptor de "registro técnico no Discord" existe, mas o bot **não publica** esse registro; os erros aparecem na tela de Integrações.

### 14.3.1 Estrutura da divisão no Discord

Quando o Fundador **cria uma divisão** no site, o bot cria no Discord **uma categoria, dois canais (chat geral e chat de voz) e dois cargos**: um para os **membros** da divisão e outro para os **subadmins** (até dois). A categoria fica **visível só para esses dois cargos** (e para o bot), e o cargo de subadmin também ganha acesso ao **chat dos subadmins**. Os IDs criados ficam guardados no site (tabela `discord_divisions`); o bot os carrega ao iniciar. Quem é colocado na divisão recebe o cargo e a mensagem no chat da divisão; quem vira subadmin recebe o cargo e duas mensagens. **Ao apagar a divisão no site**, o bot **apaga** a categoria, os canais e os cargos que ele criou (divisões configuradas à mão no arquivo de IDs **não** são apagadas pelo bot). Desativar uma divisão **não** apaga nada no Discord. A tarefa só roda com a automação do Discord ligada.

### 14.4 Se o bot estiver fora do ar

O site **não depende** do bot para funcionar: as ações são concluídas normalmente e as tarefas do Discord **ficam numa fila**, tentando de novo com esperas crescentes (de 1 minuto até 6 horas, no máximo 10 tentativas). Tarefas que **não adianta repetir** (falta de permissão no servidor, cargo ou canal inexistente, configuração faltando) são **encerradas com erro** e a equipe é avisada. Em **Integrações** a equipe vê se o bot está **online** (sem sinal por mais de 90 segundos = offline), as tarefas pendentes e com falha, e pode **repetir** uma tarefa ou todas (com permissão).

---

## 15. Planilha do Google

A planilha é uma **cópia de consulta**, de **mão única** (site → planilha). **Nada digitado nela volta para o site.** Ela tem **três abas**:

| Aba | Conteúdo | Comportamento |
| :-- | :-- | :-- |
| **Membros** | uma linha por cadastro: código, data, UID, nick, contatos, idade, dispositivo, marcações (WhatsApp, Discord, clã, tag), situação, **estado do processo**, **cargo** (Fundador, Administrador, Subadmin, Membro, Candidato, Banido) e divisão | atualizada sempre que algo da pessoa muda |
| **Divisões** | nome, líderes, quantidade de membros, capacidade e situação (ativa/inativa) | divisão removida vira "inativa", nada é apagado |
| **Histórico** | os acontecimentos da vida da pessoa no processo (cadastro, aprovação, teste, entrada, divisão, vínculo, banimento aprovado…) | **só acrescenta**; nunca reescreve |

- Colunas **preenchidas à mão** pelo clã (por exemplo "Pontuação" e a "Descrição" das divisões) e as **fórmulas do painel** da planilha **nunca são tocadas**.
- **Nunca** vão para a planilha: senha, qualquer dado de acesso, número de Discord, e-mail ou informação técnica interna.
- Os envios são **em lote, a cada poucos minutos**; se a planilha estiver fora do ar, o site **tenta de novo sozinho** e a tela de Integrações mostra o estado: **Sincronizado, Pendente, Com falha ou Não configurada**. Com permissão, a equipe pode **reenviar as pendências** ou **reenviar tudo** (reconstrução, depois de uma migração).
- Se alguém **mudar o nome de um cabeçalho ou trocar colunas de lugar**, o envio é **recusado inteiro** (nada é gravado) e o estado vira "Com falha", apontando a coluna.

---

## 16. Notificações

Diferente do histórico, uma **notificação** é um **aviso que pede ação** e some quando a causa deixa de existir. Aparece no menu com um **contador** e na tela **Notificações**, em três abas: **Pendentes · Lidas · Resolvidas**.

| Aviso | Quando | Quem recebe |
| :-- | :-- | :-- |
| Novo cadastro aguardando decisão | alguém se cadastra | Fundador; quem decide cadastros |
| Avaliação aguardando resultado | alguém recebe a vaga | Fundador; quem registra resultados |
| Vaga aguardando liberação | resultado registrado | Fundador; quem gere vagas |
| Aprovado, sem divisão disponível | aprovado sem divisão elegível | Fundador; quem aloca |
| Divisão sem líder | divisão ativa sem Subadmin | Fundador; quem vê a gestão de divisões |
| Hora de escolher a liderança | 15 entradas em 7 dias | Fundador; quem vê a gestão de divisões; Subadmin da divisão |
| Pedido de banimento | novo pedido | Fundador; quem decide banimentos |
| Pedido de transferência | novo pedido | Fundador; quem aloca |
| Tarefa do Discord com falha | tarefa encerrada com erro | Fundador; quem vê o estado do bot |
| Falha ao enviar à planilha | envio com falha | Fundador; quem vê o estado da planilha |
| Resultado sem Discord confirmado | resultado de quem não tem vínculo | Fundador; quem vê o estado do bot |

Quem **recebe** é calculado **na hora**, conforme as permissões do momento; cada pessoa recebe **uma só vez**. **Marcar como lida** é livre para quem recebe; **resolver** exige a permissão de resolver (ou o equivalente do Subadmin na própria divisão) e aceita anotação. Quando a causa desaparece (por exemplo, o cadastro foi decidido), o aviso é **resolvido sozinho** para todos. Nada é apagado na hora: avisos resolvidos há mais de 90 dias são limpos, e o histórico permanece.

---

### 16.1 Notificações no aparelho (push)

Além da central do site, a pessoa pode receber o aviso como **notificação do navegador** no Windows, no Android e no iPhone (neste, só com o site **instalado na tela inicial**, iOS 16.4 ou mais novo). Ativa em *Perfil › Notificações no aparelho*; depende da **permissão** dada ao navegador e vale por aparelho. Recebem **todos que já recebem aviso no site**: a equipe (avisos da central que pedem decisão) e os jogadores (por exemplo, cadastro aprovado, vaga liberada, entrada no clã). O texto é **sempre genérico** ("Você tem um aviso novo"): nada de nome, UID, contato ou motivo; os detalhes só aparecem no site, depois do login. O envio sai em até cerca de 5 minutos (no ritmo do cron) e aparelhos que deixam de responder são removidos sozinhos.

## 17. Histórico

O **Histórico** mostra os acontecimentos **do mais recente ao mais antigo**, **somente leitura**, filtrável por tipo: **Cadastros · Avaliações · Membros · Sistema**.

- Com a permissão de **histórico global** (e o Fundador) a pessoa vê tudo, inclusive eventos do **Sistema** (configurações, planilha, permissões, desativação de divisões…).
- Com a de **histórico de pessoas**, vê só os eventos de pessoas, sem o Sistema.
- O **Subadmin** vê o histórico dos membros e da própria divisão, se liberado.
- O **jogador** vê, em "Meu processo", só os eventos que dizem respeito a ele e são próprios para ele.
- Cada linha tem **quem fez, quando, o quê e a anotação**. Dados sensíveis **nunca** entram no texto do histórico.
- **O histórico não se apaga nem se edita**, nem quando a conta de alguém é excluída (a ligação com a conta some, o registro fica).

---

## 18. Configurações do Fundador

Tela **exclusiva do Fundador**; cada seção tem o seu **Salvar** e envia **só o que mudou**; cada mudança fica no histórico (valor antes e depois).

1. **Recrutamento** — abrir ou pausar.
2. **Automações** (interruptores): distribuição automática em divisões · sincronização de cargos no Discord · boas-vindas ao servidor · boas-vindas ao clã · boas-vindas à divisão · aviso de novo Administrador · aviso de novo Subadmin · aviso de novo cadastro · registro técnico. *A segurança (assinaturas, limites de tentativa, Fundador único) não tem interruptor.*
3. **Encaminhamento ao teste** — ligar/desligar o encaminhamento pelo WhatsApp e pelo Discord.
4. **Vagas** — nome, link de convite, ordem e liga/desliga de cada uma das 10 vagas (as vagas não se criam nem se apagam).
5. **Links oficiais** — convite público do Discord (o do canal **Chat-Geral**) e da Comunidade WhatsApp (só endereços oficiais `chat.whatsapp.com`, `discord.gg` ou `discord.com`). Os convites de **recrutamento** do Discord não ficam aqui nem em textos do clã: o site os entrega a cada candidato, pela vaga (item 4).
6. **Campos visíveis ao Administrador** — ver seção 19.

Na tela **Integrações** (Fundador e quem tiver permissão): estado da **planilha** (com o **último motivo informado** quando o Google recusa um envio) e estado do **bot** e das tarefas.

---

## 19. Dados pessoais e privacidade

**Páginas institucionais (públicas, linkadas no rodapé):** **Política de Privacidade** (quais dados são coletados, para quê, com quem passam, quem acessa, por quanto tempo ficam, direitos da pessoa e a regra para jovens de 16 e 17 anos), **Termos de Uso** (cadastro, análise e teste, conta, uso aceitável, conduta e remoção, disponibilidade, responsabilidade) e **Contato** (o TikTok do clã e o Instagram do Fundador, que também desenvolve o site; nunca Discord ou WhatsApp). Os textos descrevem o que o sistema faz hoje e **precisam de revisão do dono do clã antes de publicar** (não são aconselhamento jurídico); se o sistema passar a coletar algo novo, os textos mudam junto.

- **Visitantes** nunca veem Discord nem WhatsApp do clã nas páginas públicas: só o **TikTok** do clã (`@team7ds.bs`); o Instagram do Fundador aparece só na página Contato. Os links de Discord e WhatsApp só aparecem **depois** que a pessoa passa no teste.
- **A senha** só existe no aparelho da pessoa; o site guarda apenas uma versão irreconhecível e **ninguém consegue ler a senha**, nem o Fundador.
- **Contatos e dados pessoais** (nome, idade, Discord, WhatsApp) **não aparecem nas listas**. O **Fundador vê tudo**; o **Administrador e o Subadmin só veem os grupos de campos que o Fundador liberar** (nome, idade, Discord, WhatsApp). O que está oculto aparece como oculto, nunca como vazio.
- **A planilha e as mensagens do Discord** só levam o mínimo necessário (seções 14 e 15).
- **O IP** das pessoas só é usado para limitar tentativas e **nunca é guardado de forma legível**.
- **Prazos de guarda:** sessões vencidas, contadores de tentativas e filas técnicas são apagados todo dia; avisos resolvidos, depois de 90 dias; cadastro, resultado do teste e histórico ficam enquanto forem necessários à gestão do clã. A pessoa pode **pedir correção ou exclusão**.
- **Excluir uma conta** (para quem esqueceu a senha ou pediu exclusão) é uma operação do Fundador; a linha na planilha é apagada à mão.
- **Textos legais:** se o que o site coleta ou com quem compartilha mudar, a Política de Privacidade e os Termos de Uso precisam ser atualizados (com a data de atualização) e publicados no mesmo dia, para continuarem verdadeiros.
- **Quem vê o quê:** o Administrador fica **sem** campos pessoais, a menos que realmente precise; o Fundador libera só os grupos necessários, no bloco **Campos visíveis ao Administrador** de *Gestão › Configurações*.
- **Conduta da equipe com dados de jogadores:** nome, idade e WhatsApp ficam no painel e na planilha; não saem em prints de grupos nem em exportações sem motivo. Quando alguém sai da equipe, perde no **mesmo dia** o cargo (Administrador ou Subadmin), o acesso à planilha e o Discord de staff.
- **Jovens:** o clã recebe jogadores jovens: coleta-se só o necessário (a regra para 16 e 17 anos está na Política de Privacidade) e idade ou nome de ninguém é divulgado publicamente; nenhuma lista de membros com nome ou idade vai para páginas públicas.
- **Planilha:** é espelho, então o que se digita nela **não** volta ao site; só quem precisa edita (os demais como leitores) e o histórico de versões do Google fica ligado.
- **Backups** do banco contêm dados pessoais: ficam em local privado, só os mais recentes (de 4 a 8 semanais) são mantidos e nunca vão para um repositório público.
- **Suspeita de vazamento:** troca-se segredos e encerram-se as sessões, troca-se senhas e a verificação em duas etapas das contas que controlam o sistema, avisam-se de forma simples os jogadores afetados e registra-se o que aconteceu.

---

## 20. O que a aplicação NÃO faz

- **Não aprova nem reprova ninguém sozinha** (cadastro, teste e banimento são decisões humanas).
- **Não recupera senha** por e-mail ou SMS (não há e-mail no sistema).
- **Não conduz o teste:** a aplicação encaminha para o grupo/canal; quem aplica o teste é a equipe.
- **Não tem votação de liderança:** ela acontece fora do site e o Fundador só **registra** os escolhidos.
- **Não edita o cadastro depois de enviado**: o Perfil só deixa **completar** o contato que faltava (seção 3.1). Trocar um contato já informado é com a administração.
- **Não lê o Discord/WhatsApp** da pessoa, não envia mensagem privada e não marca `@everyone`.
- **Não recebe dados de volta da planilha.**
- **Não substitui o jogo:** "está no clã dentro do jogo" e "aplicou a tag" são marcações **manuais** da equipe.
- **Não tem aplicativo próprio:** funciona no navegador (computador e celular).
- **Não guarda cartões, pagamentos ou documentos.**

---

## 21. Glossário

| Termo | Significado |
| :-- | :-- |
| **UID** | número do jogador no Blood Strike (8 a 12 dígitos); é o "usuário" do login |
| **ID do clã** | `568353`, número do clã dentro do jogo (não é UID de ninguém) |
| **Código** | etiqueta pública do cadastro (`7DS-C0001`) |
| **Tentativa** | cada passagem de uma pessoa pelo teste (nº 1, 2, 3…) |
| **Vaga** | grupo de WhatsApp ou canal de Discord onde o teste acontece (5 por plataforma) |
| **Fila** | ordem de espera por vaga, por plataforma |
| **Integração** | a pessoa entrar de fato nas comunidades do clã, confirmada pela equipe |
| **Divisão** | grupo do clã, com capacidade e líderes |
| **Fila de espera por divisão** | aprovados que aguardam espaço numa divisão |
| **Marcações** | quatro confirmações manuais por membro (clã no jogo, WhatsApp, Discord, tag) |
| **Notificação** | aviso que pede ação; **histórico** é o registro permanente |
| **Subadmin** | líder de uma divisão (designação, não cargo) |
| **Permissão crítica** | permissão que pede confirmação extra do Fundador |
| **Espelho** | a planilha, que só recebe cópia do site |
