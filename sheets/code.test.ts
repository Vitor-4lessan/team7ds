// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { buildSpreadsheet, FakeSheet, load, MEMBER_HEADERS, PANEL_LABELS, sign } from "./fake-google";

// Colunas (1 = A) — as mesmas da planilha real. Os testes NUNCA usam o Code.gs para descobrir a posição.
const C = { id: 1, date: 2, uid: 3, nick: 4, dUser: 5, dDisp: 6, wNum: 7, wName: 8, age: 9, dev: 10, wh: 11, ds: 12, clan: 13, tag: 14, active: 15, score: 16, state: 17, role: 18, div: 19, unique: 20, panelL: 21, panelV: 22, spare: 23 };

const member = (n: number, extra: Record<string, unknown> = {}) => {
  const id = `7DS-C${String(n).padStart(4, "0")}`;
  return {
    key: `row:${id}`,
    kind: "ROW",
    data: {
      id,
      createdAt: "2026-10-28T10:00:00.000Z",
      uid: String(10000000 + n),
      nick: `nick${n}`,
      discordUsername: null,
      discordDisplay: null,
      whatsappNumber: null,
      whatsappName: null,
      age: 20,
      device: "Mobile",
      whatsappJoined: "Não",
      discordJoined: "Não",
      inGameClan: "Não",
      gameTagApplied: "Não",
      active: "Não",
      state: "Cadastro pendente",
      role: "Candidato",
      division: null,
      ...extra,
    },
  };
};
const event = (id: number, extra: Record<string, unknown> = {}) => ({
  key: `evt:${id}`,
  kind: "EVENT",
  data: { id, uid: "10000001", nick: "nick1", type: "Cadastro recebido", description: "", actor: "Sistema", at: "2026-10-28T10:00:00.000Z", ...extra },
});
const division = (id: number, extra: Record<string, unknown> = {}) => ({
  key: `div:${id}`,
  kind: "DIVISION",
  data: { id, name: "1ª Divisão", leader1: "lider", leader2: null, members: 12, capacity: 30, status: "ativa", ...extra },
});
const removedDivision = (id: number) => ({ key: `div:${id}`, kind: "DIVISION", data: { id, removed: 1 } });

type G = ReturnType<typeof load>;
const ok = (res: { ok: boolean; results?: Array<{ ok: boolean }> }) => res.ok && res.results!.every((r) => r.ok);
const rowOf = (s: FakeSheet, r: number, from = 1, to = 19) => Array.from({ length: to - from + 1 }, (_, i) => s.cell(r, from + i));
/** Colunas que o script NUNCA pode gravar em cada aba */
const touchedCols = (s: FakeSheet) => new Set(s.writes.flatMap((w) => Array.from({ length: w.nCols }, (_, i) => w.col + i)));

describe("Apps Script (Code.gs) com a estrutura REAL da planilha, executado em Node com o Google simulado", () => {
  let g: G;
  beforeEach(() => {
    g = load();
  });

  describe("cadastro novo e atualização (aba Membros)", () => {
    it("cadastro: grava a linha 3 com cada valor na coluna certa (A–O e Q–S)", () => {
      const res = g.send(
        sign([
          member(1, {
            discordUsername: "fulano#1",
            discordDisplay: "Fulano",
            whatsappNumber: "+5511999990000",
            whatsappName: "Fulano Zap",
            device: "Computador",
            whatsappJoined: "Sim",
            discordJoined: "Sim",
            inGameClan: "Sim",
            gameTagApplied: "Não",
            active: "Sim",
            state: "Membro ativo",
            role: "Membro",
            division: "1ª Divisão",
          }),
        ]),
      );
      expect(res).toEqual({ ok: true, results: [{ key: "row:7DS-C0001", ok: true }] });
      const m = g.sheet("Membros");
      expect(m.cell(3, C.id)).toBe("7DS-C0001");
      expect(m.cell(3, C.date)).toBeInstanceOf(Date);
      expect((m.cell(3, C.date) as Date).toISOString()).toBe("2026-10-28T10:00:00.000Z");
      expect(m.cell(3, C.uid)).toBe("10000001"); // texto, não número
      expect(m.cell(3, C.nick)).toBe("nick1");
      expect(m.cell(3, C.dUser)).toBe("fulano#1");
      expect(m.cell(3, C.dDisp)).toBe("Fulano");
      expect(m.cell(3, C.wNum)).toBe("+5511999990000"); // texto literal, sem virar fórmula
      expect(m.cell(3, C.wName)).toBe("Fulano Zap");
      expect(m.cell(3, C.age)).toBe(20);
      expect(m.cell(3, C.dev)).toBe("Computador");
      expect([C.wh, C.ds, C.clan, C.tag, C.active].map((c) => m.cell(3, c))).toEqual(["Sim", "Sim", "Sim", "Não", "Sim"]);
      expect(m.cell(3, C.state)).toBe("Membro ativo");
      expect(m.cell(3, C.role)).toBe("Membro");
      expect(m.cell(3, C.div)).toBe("1ª Divisão");
      expect(m.formulas.size).toBe(PANEL_LABELS.length); // só as fórmulas do painel; nenhuma criada por injeção
    });

    it("valores opcionais ausentes ficam vazios (nunca 'null' ou 'undefined')", () => {
      g.send(sign([member(1)]));
      const m = g.sheet("Membros");
      for (const c of [C.dUser, C.dDisp, C.wNum, C.wName, C.div]) expect(m.cell(3, c)).toBe("");
      expect(m.rows.flat().map(String).join("|")).not.toMatch(/null|undefined/);
    });

    it("atualização/mudança de situação: mesma linha, sem duplicar, só o que mudou", () => {
      g.send(sign([member(1), member(2)]));
      const m = g.sheet("Membros");
      m.writes.length = 0;
      const res = g.send(sign([member(1, { active: "Sim", state: "Membro ativo", role: "Membro", division: "1ª Divisão" })]));
      expect(ok(res)).toBe(true);
      expect(m.cell(3, C.active)).toBe("Sim");
      expect(m.cell(3, C.state)).toBe("Membro ativo");
      expect(m.cell(3, C.div)).toBe("1ª Divisão");
      expect(m.cell(4, C.id)).toBe("7DS-C0002"); // a outra linha não foi mexida
      expect(m.cell(5, C.id)).toBe("");
      expect(m.getLastRow()).toBeLessThanOrEqual(16); // nenhuma linha nova de dados
      // dois grupos (A–O e Q–S) alterados na mesma linha 3: nenhuma gravação fora da linha 3
      expect(m.writes.every((w) => w.row === 3)).toBe(true);
    });

    it("troca de divisão e de cargo atualizam S e R", () => {
      g.send(sign([member(1, { division: "1ª Divisão", role: "Membro", state: "Membro ativo", active: "Sim" })]));
      g.send(sign([member(1, { division: "2ª Divisão", role: "Subadmin", state: "Membro ativo", active: "Sim" })]));
      const m = g.sheet("Membros");
      expect(m.cell(3, C.div)).toBe("2ª Divisão");
      expect(m.cell(3, C.role)).toBe("Subadmin");
    });

    it("reenviar o mesmo cadastro NÃO grava nada (idempotente)", () => {
      g.send(sign([member(1, { whatsappNumber: "0119999" }), member(2)]));
      const m = g.sheet("Membros");
      const before = m.ops.setValues;
      const res = g.send(sign([member(1, { whatsappNumber: "0119999" }), member(2)]));
      expect(ok(res)).toBe(true);
      expect(m.ops.setValues).toBe(before);
    });

    it("novos cadastros entram depois do ÚLTIMO ID preenchido, sem pular nem sobrescrever linhas do dono", () => {
      const m = g.sheet("Membros");
      m.seed(3, C.id, "7DS-C0900");
      m.seed(3, C.uid, "99999999");
      m.seed(4, C.id, "7DS-C0901");
      m.seed(4, C.uid, "99999998");
      m.seed(6, C.score, 77); // Pontuação do dono em uma linha vazia mais abaixo
      g.send(sign([member(1)]));
      expect(m.cell(5, C.id)).toBe("7DS-C0001");
      expect(m.cell(3, C.id)).toBe("7DS-C0900");
      expect(m.cell(6, C.score)).toBe(77);
    });

    it("lote com muitos cadastros novos: gravações em lote (2 chamadas), não uma por linha", () => {
      const m = g.sheet("Membros");
      const items = Array.from({ length: 20 }, (_, i) => member(i + 1));
      const res = g.send(sign(items));
      expect(ok(res)).toBe(true);
      expect(m.ops.setValues).toBe(2); // A–O e Q–S
      expect(m.cell(22, C.id)).toBe("7DS-C0020");
      expect(m.cell(3, C.id)).toBe("7DS-C0001");
    });

    it("a aba cresce quando faltam linhas (insertRowsAfter) e nunca passa da linha 9195", () => {
      const m = g.sheet("Membros");
      m.maxRows = 5;
      const res = g.send(sign([member(1), member(2), member(3), member(4), member(5)]));
      expect(ok(res)).toBe(true);
      expect(m.maxRows).toBeGreaterThanOrEqual(7);
      expect(m.cell(7, C.id)).toBe("7DS-C0005");
      // cheia até a 9195: o próximo é recusado e nada é escrito
      const h = load();
      const mm = h.sheet("Membros");
      mm.maxRows = 9300;
      mm.seed(9195, C.id, "7DS-C0999");
      mm.seed(9195, C.uid, "88888888");
      mm.writes.length = 0;
      const r2 = h.send(sign([member(1)]));
      expect(r2.results[0]).toMatchObject({ ok: false });
      expect(r2.results[0].error).toContain("9195");
      expect(mm.writes).toHaveLength(0);
      expect(mm.cell(9196, C.id)).toBe("");
    });

    it("UID repetido em outra linha é recusado (nunca dois cadastros com o mesmo UID)", () => {
      g.send(sign([member(1)]));
      const m = g.sheet("Membros");
      const dup = member(2, { uid: "10000001" });
      const res = g.send(sign([dup, member(3)]));
      expect(res.results[0]).toMatchObject({ key: "row:7DS-C0002", ok: false });
      expect(res.results[0].error).toContain("UID");
      expect(res.results[1]).toEqual({ key: "row:7DS-C0003", ok: true });
      expect(m.rows.flat()).not.toContain("7DS-C0002");
    });

    it("ID repetido na planilha (erro do dono) não é adivinhado: o item falha", () => {
      const m = g.sheet("Membros");
      m.seed(3, C.id, "7DS-C0001");
      m.seed(4, C.id, "7DS-C0001");
      const res = g.send(sign([member(1)]));
      expect(res.results[0]).toMatchObject({ ok: false });
      expect(res.results[0].error).toContain("repetido");
    });
  });

  describe("coluna proibidas e painel dinâmico: P, T–W (painel em U:V) e C de Divisões nunca são tocadas", () => {
    it("depois de muitos envios, nenhuma gravação passa por P, T–W e as fórmulas do painel estão idênticas", () => {
      const m = g.sheet("Membros");
      m.seed(3, C.score, 55); // pontuação do dono (será uma linha "adotada" mais abaixo)
      m.seed(3, C.unique, "uuid-do-dono");
      const formulasBefore = new Map(m.formulas);
      const panelBefore = Array.from({ length: 15 }, (_, i) => [m.cell(1 + i, C.panelL), m.cell(1 + i, C.panelV)]);
      m.seed(3, C.id, "7DS-C0001"); // linha do dono que o script vai atualizar
      m.seed(3, C.uid, "10000001");
      g.send(sign([member(1), member(2), member(3)]));
      g.send(sign([member(1, { active: "Sim", state: "Membro ativo", role: "Membro" }), member(4)]));
      expect(touchedCols(m).has(C.score)).toBe(false);
      for (const c of [C.unique, C.panelL, C.panelV, C.spare]) expect(touchedCols(m).has(c)).toBe(false);
      expect(m.cell(3, C.score)).toBe(55);
      expect(m.cell(3, C.unique)).toBe("uuid-do-dono");
      expect(m.formulas).toEqual(formulasBefore);
      expect(Array.from({ length: 15 }, (_, i) => [m.cell(1 + i, C.panelL), m.cell(1 + i, C.panelV)])).toEqual(panelBefore);
      expect(m.cell(1, C.panelL)).toBe("PAINEL DINÂMICO");
    });

    it("em Divisões, a coluna C (Descrição) do dono fica intacta", () => {
      const d = g.sheet("Divisões");
      d.seed(3, 1, 1);
      d.seed(3, 2, "Antiga");
      d.seed(3, 3, "descrição escrita à mão");
      g.send(sign([division(1)]));
      g.send(sign([division(1, { members: 13 })]));
      expect(d.cell(3, 3)).toBe("descrição escrita à mão");
      expect(touchedCols(d).has(3)).toBe(false);
      expect(d.cell(3, 2)).toBe("1ª Divisão");
    });

    it("nunca limpa nem sobrescreve intervalos grandes: toda gravação é pequena e dentro da própria linha", () => {
      g.send(sign([member(1), member(2), member(3)]));
      g.send(sign([member(2, { state: "Banido", active: "Não", role: "Banido" })]));
      for (const w of g.sheet("Membros").writes) expect(w.col + w.nCols - 1).toBeLessThanOrEqual(19);
    });
  });

  describe("validação da estrutura (cabeçalhos da linha 2)", () => {
    it("tolera espaços, acentos, maiúsculas, caracteres invisíveis, '✔' e anotação entre parênteses", () => {
      const m = g.sheet("Membros");
      m.seed(2, C.uid, "  UID do Blood\u200B ");
      m.seed(2, C.wNum, "Número WhatsApp");
      m.seed(2, C.wh, "WH ✓");
      m.seed(2, C.clan, "CLÃ✔\uFE0F");
      m.seed(2, C.dev, "Dispositivo (Mobile/Computador/Ambos)");
      m.seed(2, C.active, "\u00A0ATIVO/INATIVO✔\u00A0"); // variação de caixa, espaço rígido e outro "✓"
      expect(ok(g.send(sign([member(1)])))).toBe(true);
      expect(m.cell(3, C.id)).toBe("7DS-C0001");
    });

    it('a coluna O com o nome antigo "Situação" (planilha de outra versão) recusa o lote inteiro e nada é gravado', () => {
      const m = g.sheet("Membros");
      m.seed(2, C.active, "Situação");
      const r = g.send(sign([member(1)]));
      expect(ok(r)).toBe(false);
      expect(m.writes.filter((w) => w.row >= 3)).toEqual([]);
    });

    it("coluna renomeada ou fora do lugar: recusa o lote INTEIRO da aba, diz a coluna e não grava nada", () => {
      const m = g.sheet("Membros");
      const trocado = m.cell(2, C.nick);
      m.seed(2, C.nick, m.cell(2, C.uid));
      m.seed(2, C.uid, trocado);
      const res = g.send(sign([member(1), member(2), division(1)]));
      expect(res.ok).toBe(true);
      expect(res.results[0]).toMatchObject({ ok: false });
      expect(res.results[0].error).toContain("coluna C");
      expect(res.results[1]).toMatchObject({ ok: false });
      expect(res.results[2]).toEqual({ key: "div:1", ok: true }); // outra aba, estrutura certa
      expect(m.writes).toHaveLength(0);
    });

    it("cada um dos 19 cabeçalhos é conferido (renomear qualquer um recusa)", () => {
      MEMBER_HEADERS.forEach((_, i) => {
        const h = load();
        h.sheet("Membros").seed(2, i + 1, "Outra coisa");
        const res = h.send(sign([member(1)]));
        expect(res.results[0].ok, `coluna ${i + 1}`).toBe(false);
        expect(h.sheet("Membros").writes).toHaveLength(0);
      });
    });

    it("aba ausente: erro claro e NENHUMA aba é criada", () => {
      const h = load({ sheets: buildSpreadsheet().filter((s) => s.name !== "Divisões") });
      const res = h.send(sign([division(1), member(1)]));
      expect(res.results[0]).toMatchObject({ ok: false });
      expect(res.results[0].error).toContain("Divisões");
      expect(res.results[1]).toEqual({ key: "row:7DS-C0001", ok: true });
      expect([...h.sheets.keys()].sort()).toEqual(["Histórico", "Membros"]);
    });

    it("planilha sem as colunas todas (menos de 19): recusa", () => {
      const s = new FakeSheet("Membros");
      s.seed(2, 1, "ID");
      const h = load({ sheets: [s] });
      expect(h.send(sign([member(1)])).results[0]).toMatchObject({ ok: false });
    });
  });

  describe("aba Divisões", () => {
    it("cria e atualiza: nome, líderes, quantidade de membros (dado oficial), capacidade e situação", () => {
      g.send(sign([division(7, { leader1: "alfa", leader2: "beta", members: 12, capacity: 30 })]));
      const d = g.sheet("Divisões");
      expect(rowOf(d, 3, 1, 8)).toEqual([7, "1ª Divisão", "", "alfa", "beta", 12, 30, "ativa"]);
      g.send(sign([division(7, { leader1: "alfa", leader2: null, members: 13, status: "inativa" })]));
      expect(rowOf(d, 3, 1, 8)).toEqual([7, "1ª Divisão", "", "alfa", "", 13, 30, "inativa"]);
      expect(d.getLastRow()).toBe(3);
    });

    it("divisão apagada no site: a linha FICA, vira inativa, sem membros nem líderes (nada se apaga)", () => {
      g.send(sign([division(7, { leader1: "alfa", members: 0 })]));
      const d = g.sheet("Divisões");
      const res = g.send(sign([removedDivision(7), removedDivision(99)]));
      expect(ok(res)).toBe(true);
      expect(rowOf(d, 3, 1, 8)).toEqual([7, "1ª Divisão", "", "", "", 0, 30, "inativa"]);
      expect(d.getLastRow()).toBe(3); // a 99 nunca existiu: nenhuma linha criada
    });
  });

  describe("aba Histórico (só acrescenta)", () => {
    it("registra eventos em ordem, com data como data e ID único", () => {
      const res = g.send(sign([event(2, { description: "b" }), event(1, { description: "a", actor: "mod" })]));
      expect(ok(res)).toBe(true);
      const h = g.sheet("Histórico");
      expect(rowOf(h, 3, 1, 6)).toEqual([1, "10000001", "nick1", "Cadastro recebido", "a", "mod"]);
      expect(h.cell(3, 7)).toBeInstanceOf(Date);
      expect(h.cell(4, 1)).toBe(2);
    });

    it("reenvio e reprocessamento NÃO duplicam nem sobrescrevem (mesmo ID com texto diferente é ignorado)", () => {
      g.send(sign([event(1, { description: "original" }), event(2)]));
      const h = g.sheet("Histórico");
      const before = h.ops.setValues;
      const res = g.send(sign([event(1, { description: "ALTERADO" }), event(2), event(3)]));
      expect(ok(res)).toBe(true);
      expect(h.cell(3, 5)).toBe("original");
      expect(h.getLastRow()).toBe(5); // 1, 2 e 3 — nenhuma repetição
      expect(h.ops.setValues).toBe(before + 1); // só o evento novo
    });

    it("preserva o histórico já existente do dono e acrescenta depois do último ID", () => {
      const h = g.sheet("Histórico");
      h.seed(3, 1, 500);
      h.seed(3, 5, "linha antiga");
      g.send(sign([event(501)]));
      expect(h.cell(3, 5)).toBe("linha antiga");
      expect(h.cell(4, 1)).toBe(501);
    });

    it("corrige o título errado ('Planilha Divisões...') para 'Planilha Histórico | 7DS E-SPORTS'; título diferente fica como está", () => {
      expect(g.sheet("Histórico").cell(1, 1)).toBe("Planilha Divisões | 7DS E-SPORTS");
      g.send(sign([event(1)]));
      expect(g.sheet("Histórico").cell(1, 1)).toBe("Planilha Histórico | 7DS E-SPORTS");
      const h = load();
      h.sheet("Histórico").seed(1, 1, "Meu título personalizado");
      h.send(sign([event(1)]));
      expect(h.sheet("Histórico").cell(1, 1)).toBe("Meu título personalizado");
      // o título de Divisões é o certo e nunca é alterado
      expect(g.sheet("Divisões").cell(1, 1)).toBe("Planilha Divisões | 7DS E-SPORTS");
    });

    it("lê só a coluna A do histórico (não relê o histórico inteiro a cada envio)", () => {
      const h = g.sheet("Histórico");
      g.send(sign([event(1)]));
      h.ops.cellsRead = 0;
      g.send(sign([event(1)]));
      expect(h.ops.cellsRead).toBeLessThan(40); // cabeçalhos (7) + A1 + coluna A
    });
  });

  describe("segurança e validação de conteúdo", () => {
    it("assinatura inválida, segredo errado, corpo adulterado ou ts antigo/futuro: rejeitados sem escrever", () => {
      const good = sign([member(1)]);
      expect(g.send({ ...good, sig: "0".repeat(64) })).toMatchObject({ ok: false, error: "assinatura inválida" });
      expect(g.send(sign([member(1)], Date.now(), "outro-segredo"))).toMatchObject({ ok: false, error: "assinatura inválida" });
      expect(g.send({ ...good, payload: good.payload.replace("nick1", "nick2") })).toMatchObject({ ok: false, error: "assinatura inválida" });
      expect(g.send(sign([member(1)], Date.now() - 6 * 60 * 1000))).toMatchObject({ ok: false, error: "assinatura vencida" });
      expect(g.send(sign([member(1)], Date.now() + 6 * 60 * 1000))).toMatchObject({ ok: false, error: "assinatura vencida" });
      expect(g.send("não é json")).toMatchObject({ ok: false, error: "corpo inválido" });
      expect(g.send({ ts: "x", payload: 1, sig: 2 })).toMatchObject({ ok: false, error: "corpo inválido" });
      expect(g.sheet("Membros").writes).toHaveLength(0);
      expect(g.locks.acquired).toBe(0);
    });

    it("sem segredo configurado, recusa tudo; ts dentro da janela de 5 minutos é aceito", () => {
      expect(load({ secret: null }).send(sign([member(1)]))).toMatchObject({ ok: false, error: "segredo não configurado" });
      expect(g.send(sign([member(1)], Date.now() - 4 * 60 * 1000)).ok).toBe(true);
    });

    it("corpo grande demais e lote com itens demais são recusados", () => {
      expect(g.send("x".repeat(300_000))).toMatchObject({ ok: false, error: "corpo inválido" });
      const many = Array.from({ length: 51 }, (_, i) => member(i + 1));
      expect(g.send(sign(many))).toMatchObject({ ok: false, error: "itens demais no lote" });
      expect(g.sheet("Membros").writes).toHaveLength(0);
    });

    it("campo de senha, chave, sal, token, e-mail, ID do Discord ou desconhecido: só o item ofensor falha", () => {
      for (const bad of ["password", "key", "authSalt", "authHash", "token", "email", "e-mail", "senha", "discordUserId", "discord_id", "interno", "extra"]) {
        const res = g.send(sign([member(1, { [bad]: "x" }), member(2)]));
        expect(res.results[0], bad).toMatchObject({ key: "row:7DS-C0001", ok: false });
        expect(res.results[0].error).toContain("campo não permitido");
        expect(res.results[1]).toEqual({ key: "row:7DS-C0002", ok: true });
        g = load();
      }
    });

    it("ID do Discord (17+ dígitos) é recusado em QUALQUER campo de texto, inclusive no meio de uma frase", () => {
      const snow = "123456789012345678";
      for (const f of ["nick", "discordUsername", "discordDisplay", "whatsappNumber", "whatsappName", "state", "division"]) {
        const res = g.send(sign([member(1, { [f]: f === "state" ? `x ${snow} y` : snow })]));
        expect(res.results[0], f).toMatchObject({ ok: false });
      }
      expect(g.send(sign([event(1, { description: `nota: ${snow}` })])).results[0]).toMatchObject({ ok: false });
      expect(g.sheet("Membros").writes).toHaveLength(0);
      expect(g.sheet("Histórico").writes.filter((w) => w.row >= 3)).toHaveLength(0); // (a correção do título, linha 1, é à parte)
    });

    it("texto que começa com = + - @ vira texto literal (sem fórmula), em TODAS as abas", () => {
      g.send(
        sign([
          member(1, { nick: '=HYPERLINK("http://x")', discordUsername: "+55", discordDisplay: "-cmd", whatsappName: "@SUM(A1)", division: "=1+1" }),
          division(1, { name: "=A1", leader1: "+x", leader2: "-y" }),
          event(1, { description: "=IMPORTXML(1)", actor: "@x", nick: "-z" }),
        ]),
      );
      const m = g.sheet("Membros");
      expect(m.cell(3, C.nick)).toBe('=HYPERLINK("http://x")');
      expect(m.cell(3, C.dUser)).toBe("+55");
      expect(m.cell(3, C.dDisp)).toBe("-cmd");
      expect(m.cell(3, C.wName)).toBe("@SUM(A1)");
      expect(m.cell(3, C.div)).toBe("=1+1");
      // nenhuma fórmula nova em nenhuma aba (só as 14 do painel, do dono)
      expect(m.formulas.size).toBe(PANEL_LABELS.length);
      expect(g.sheet("Divisões").formulas.size).toBe(0);
      expect(g.sheet("Histórico").formulas.size).toBe(0);
    });

    it("texto só de dígitos (UID, WhatsApp, nick) mantém os zeros à esquerda", () => {
      g.send(sign([member(1, { uid: "01234567", whatsappNumber: "0119999", nick: "007" })]));
      const m = g.sheet("Membros");
      expect(m.cell(3, C.uid)).toBe("01234567");
      expect(m.cell(3, C.wNum)).toBe("0119999");
      expect(m.cell(3, C.nick)).toBe("007");
    });

    it("acentos, emojis e caracteres especiais são preservados (normalizados em NFC); invisíveis e de controle saem", () => {
      g.send(sign([member(1, { nick: "Joa\u0303o ☠ Ñandú 😀", whatsappName: "A\u202Eb\u200Bc\u0007d\ne", discordDisplay: "  Zé  " })]));
      const m = g.sheet("Membros");
      expect(m.cell(3, C.nick)).toBe("João ☠ Ñandú 😀");
      expect(m.cell(3, C.wName)).toBe("Abcd e");
      expect(m.cell(3, C.dDisp)).toBe("Zé");
    });

    it("tipos, tamanhos, vocabulário e datas inválidos falham só no item (nada é gravado dele)", () => {
      const bad: Array<[string, Record<string, unknown>]> = [
        ["idade como texto", { age: "20" }],
        ["idade fracionada", { age: 20.5 }],
        ["idade negativa", { age: -1 }],
        ["idade absurda", { age: 300 }],
        ["dispositivo fora do vocabulário", { device: "PC" }],
        ["Sim/Não em inglês", { active: "yes" }],
        ["cargo desconhecido", { role: "Chefão" }],
        ["data inválida", { createdAt: "ontem" }],
        ["data impossível", { createdAt: "2026-13-45T10:00:00.000Z" }],
        ["data sem fuso", { createdAt: "2026-10-28T10:00:00" }],
        ["ano absurdo", { createdAt: "1900-01-01T00:00:00.000Z" }],
        ["UID curto", { uid: "123" }],
        ["UID com letras", { uid: "ABCDEFGH1" }],
        ["código inválido", { id: "7DS-X1" }],
        ["nick longo demais", { nick: "x".repeat(65) }],
        ["nick não-texto", { nick: 123 }],
        ["nick vazio", { nick: "   " }],
        ["campo obrigatório nulo", { state: null }],
        ["objeto no lugar de texto", { division: { a: 1 } }],
      ];
      for (const [name, extra] of bad) {
        const item = member(1, extra);
        item.key = `row:${item.data.id}`;
        const res = g.send(sign([item, member(2)]));
        expect(res.results[0], name).toMatchObject({ ok: false });
        expect(res.results[1], name).toEqual({ key: "row:7DS-C0002", ok: true });
        g = load();
      }
    });

    it("campo obrigatório ausente (carga parcial) é recusado: nunca apaga colunas por omissão", () => {
      g.send(sign([member(1, { state: "Membro ativo" })]));
      const partial = member(1);
      delete (partial.data as Record<string, unknown>).state;
      const res = g.send(sign([partial]));
      expect(res.results[0]).toMatchObject({ ok: false });
      expect(res.results[0].error).toContain("ausente");
      expect(g.sheet("Membros").cell(3, C.state)).toBe("Membro ativo");
    });

    it("chave do item que não confere com o conteúdo, tipo desconhecido e itens malformados falham", () => {
      const wrongKey = { ...member(1), key: "row:7DS-C0002" };
      const res = g.send(sign([wrongKey, { key: "x", kind: "OUTRO", data: {} }, { key: "y", kind: "ROW" }, null, { key: "z", kind: "ROW", data: [] }]));
      expect(res.ok).toBe(true);
      expect(res.results.map((r: { ok: boolean }) => r.ok)).toEqual([false, false, false, false, false]);
      expect(g.sheet("Membros").writes).toHaveLength(0);
    });

    it("kind herdado do protótipo (constructor, __proto__) não passa", () => {
      const res = g.send(sign([{ key: "a", kind: "constructor", data: { id: 1 } }, { key: "b", kind: "__proto__", data: { id: 1 } }]));
      expect(res.results.every((r: { ok: boolean }) => !r.ok)).toBe(true);
    });

    it("doGet responde sem expor nada da planilha", () => {
      expect(JSON.parse(g.doGet().text)).toEqual({ ok: true });
    });
  });

  describe("concorrência, falhas e recuperação", () => {
    it("cada envio pega e solta a trava exatamente uma vez; envios sequenciais do mesmo cadastro nunca duplicam", () => {
      g.send(sign([member(1)]));
      g.send(sign([member(1, { state: "Membro ativo" })]));
      g.send(sign([member(1, { state: "Membro inativo" })]));
      expect(g.locks).toEqual({ acquired: 3, released: 3 });
      expect(g.sheet("Membros").cell(4, C.id)).toBe("");
      expect(g.sheet("Membros").cell(3, C.state)).toBe("Membro inativo");
    });

    it("a trava é solta mesmo quando o lote falha por estrutura", () => {
      g.sheet("Membros").seed(2, C.uid, "Errado");
      g.send(sign([member(1)]));
      expect(g.locks).toEqual({ acquired: 1, released: 1 });
    });

    it("falha do Google ao gravar: o item volta com erro (o Worker tenta de novo) e o reenvio completa sem duplicar", () => {
      let down = true;
      const h = load({ failWrites: () => down });
      const first = h.send(sign([member(1), event(1)]));
      expect(first.ok).toBe(true);
      expect(first.results.every((r: { ok: boolean }) => !r.ok)).toBe(true);
      expect(first.results[0].error).toContain("falha ao gravar");
      down = false;
      const again = h.send(sign([member(1), event(1)]));
      expect(ok(again)).toBe(true);
      expect(h.sheet("Membros").cell(3, C.id)).toBe("7DS-C0001");
      expect(h.sheet("Membros").cell(4, C.id)).toBe("");
      expect(h.sheet("Histórico").cell(3, 1)).toBe(1);
      expect(h.sheet("Histórico").cell(4, 1)).toBe("");
    });

    it("falha NO MEIO da gravação de um cadastro novo (A–O gravado, Q–S não): o reenvio completa a MESMA linha", () => {
      let calls = 0;
      const h = load({ failWrites: () => ++calls === 2 }); // 2ª gravação = grupo Q–S
      const first = h.send(sign([member(1, { state: "Membro ativo", role: "Membro", active: "Sim" })]));
      expect(first.results[0].ok).toBe(false);
      expect(h.sheet("Membros").cell(3, C.id)).toBe("7DS-C0001");
      expect(h.sheet("Membros").cell(3, C.state)).toBe(""); // metade da linha
      const again = h.send(sign([member(1, { state: "Membro ativo", role: "Membro", active: "Sim" })]));
      expect(ok(again)).toBe(true);
      expect(h.sheet("Membros").cell(3, C.state)).toBe("Membro ativo");
      expect(h.sheet("Membros").cell(3, C.role)).toBe("Membro");
      expect(h.sheet("Membros").cell(4, C.id)).toBe("");
    });

    it("um item ruim no meio do lote não impede os outros", () => {
      const res = g.send(sign([member(1), member(2, { age: "x" }), member(3)]));
      expect(res.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, false, true]);
      expect(g.sheet("Membros").cell(3, C.id)).toBe("7DS-C0001");
      expect(g.sheet("Membros").cell(4, C.id)).toBe("7DS-C0003");
    });

    it("propriedade SPREADSHEET_ID usa openById (script fora da planilha)", () => {
      const h = load({ props: { SPREADSHEET_ID: "abc" } });
      expect(ok(h.send(sign([member(1)])))).toBe(true);
    });
  });

  describe("desempenho (chamadas à API do Google)", () => {
    it("um lote só de Membros abre só a aba Membros: lê A:S uma vez e não toca nas outras abas", () => {
      g.send(sign([member(1)]));
      const d = g.sheet("Divisões");
      const h = g.sheet("Histórico");
      expect(d.ops.getValues + d.ops.setValues).toBe(0);
      expect(h.ops.getValues + h.ops.setValues).toBe(0);
    });

    it("20 atualizações de linhas existentes: no máximo 2 gravações por linha e nenhuma se nada mudou", () => {
      const items = Array.from({ length: 20 }, (_, i) => member(i + 1));
      g.send(sign(items));
      const m = g.sheet("Membros");
      m.ops.setValues = 0;
      g.send(sign(items));
      expect(m.ops.setValues).toBe(0);
      g.send(sign(items.map((_, i) => member(i + 1, { state: "Membro ativo", active: "Sim", role: "Membro" }))));
      expect(m.ops.setValues).toBeLessThanOrEqual(40);
    });
  });
});
