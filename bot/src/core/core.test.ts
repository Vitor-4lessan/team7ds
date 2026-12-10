import { describe, expect, it } from "vitest";
import { createApiV2 } from "./client.ts";
import { execute, kickRecruitmentGuest, reconcileMember, type ExecDeps } from "./executor.ts";
import { createGatewayHandlers } from "./gateway.ts";
import { keyForRoleId, mergeDivisionStructures, parseIds, roleIdFor } from "./ids.ts";
import { handleLink } from "./link-command.ts";
import { createLoop, mapError, nextDelayMs } from "./loop.ts";
import { registrationNotice, render } from "./messages.ts";
import type { DiscordPort } from "./ports.ts";
import { type BotEvent, type LeasedJob } from "./types.ts";

const G = "100000000000000001";
const R = {
  community: "200000000000000001",
  clan: "200000000000000002",
  admins: "200000000000000003",
  rec: ["300000000000000001", "300000000000000002", "300000000000000003", "300000000000000004", "300000000000000005"],
  div1: "400000000000000001",
  sub1: "400000000000000002",
  div2: "400000000000000003",
};
const raw = {
  roles: { community: R.community, clan: R.clan, admins: R.admins, recruitment: R.rec },
  divisions: {
    "1": { memberRoleId: R.div1, subadminRoleId: R.sub1, chatChannelId: "500000000000000001" },
    "2": { memberRoleId: R.div2, chatChannelId: "500000000000000002" },
  },
  channels: {
    clanWelcome: "500000000000000003",
    adminChat: "500000000000000004",
    staffNotice: "500000000000000005",
    serverWelcome: "500000000000000009",
    clanWelcome2: "500000000000000010",
    subadminChat: "500000000000000011",
  },
};
const { ids } = parseIds(raw, G);
const U = "600000000000000001";

class FakePort implements DiscordPort {
  roles = new Set<string>();
  present = true;
  manage = true;
  kickable = true;
  calls: string[] = [];
  sent: Array<{ ch: string; content: string; mention: string | null }> = [];
  failOnSend: unknown = null;
  async getMember() {
    return this.present ? { id: U, roleIds: new Set(this.roles) } : null;
  }
  async addRoles(_u: string, r: string[]) {
    this.calls.push("add:" + r.join(","));
    r.forEach((x) => this.roles.add(x));
  }
  async removeRoles(_u: string, r: string[]) {
    this.calls.push("remove:" + r.join(","));
    r.forEach((x) => this.roles.delete(x));
  }
  async kick() {
    this.calls.push("kick");
  }
  async sendMessage(ch: string, content: string, mention: string | null) {
    if (this.failOnSend) throw this.failOnSend;
    this.sent.push({ ch, content, mention });
  }
  async canManageRoles() {
    return this.manage;
  }
  async canKick() {
    return this.kickable;
  }
  created: Array<{ name: string; subadminChannelId?: string }> = [];
  deleted: string[] = [];
  async createDivisionStructure(o: { name: string; subadminChannelId?: string }) {
    this.created.push(o);
    return {
      categoryId: "700000000000000001",
      chatChannelId: "700000000000000002",
      voiceChannelId: "700000000000000003",
      memberRoleId: "700000000000000004",
      subadminRoleId: "700000000000000005",
    };
  }
  async deleteDivisionStructure(st: { categoryId: string }) {
    this.deleted.push(st.categoryId);
  }
}

const job = (
  kind: LeasedJob["kind"],
  data: Record<string, unknown> = {},
  payload: Record<string, unknown> = {},
): LeasedJob => ({ id: 1, kind, leaseToken: "tok-12345678", attempt: 1, payload, data });
const rec = (o: Record<string, unknown>) =>
  job("RECONCILE_MEMBER", { identity: "CONFIRMED", discordUserId: U, recruitment: "REMOVE", ...o });
function deps(port: FakePort) {
  const d: ExecDeps = { port, ids };
  return { d };
}

describe("IDs do Discord", () => {
  it("chave estável <-> ID, por divisão (nunca pelo nome)", () => {
    expect(roleIdFor(ids, "DIVISION:1")).toBe(R.div1);
    expect(roleIdFor(ids, "SUBADMIN:1")).toBe(R.sub1);
    expect(roleIdFor(ids, "SUBADMIN:2")).toBeNull(); // divisão 2 sem cargo de liderança configurado
    expect(keyForRoleId(ids, R.div2)).toBe("DIVISION:2");
    expect(keyForRoleId(ids, R.rec[0]!)).toBeNull();
  });
  it("valores de exemplo viram problemas (bot sobe DEGRADED, não quebra)", () => {
    const r = parseIds({ roles: { community: "REPLACE_ME", recruitment: [] } }, G);
    expect(r.problems.length).toBeGreaterThan(2);
    expect(r.ids.roles.community).toBe("");
  });
});

describe("reconciliação de cargos", () => {
  it("adiciona só o que falta e remove só do conjunto gerenciado; nunca toca cargos alheios", async () => {
    const p = new FakePort();
    p.roles = new Set([R.community, R.clan, R.div2, "999999999999999999"]);
    const { d } = deps(p);
    const out = await reconcileMember(rec({ desired: ["COMMUNITY", "CLAN", "DIVISION:1"] }), d);
    expect(out.added).toEqual(["DIVISION:1"]);
    expect(out.removed).toEqual(["DIVISION:2"]);
    expect(p.roles.has("999999999999999999")).toBe(true);
  });
  it("idempotente: reexecutar não chama o Discord", async () => {
    const p = new FakePort();
    p.roles = new Set([R.community, R.clan, R.div1]);
    const { d } = deps(p);
    await reconcileMember(rec({ desired: ["COMMUNITY", "CLAN", "DIVISION:1"] }), d);
    expect(p.calls).toEqual([]);
  });
  it("INATIVO/BANIDO: remove clã, divisão, liderança e administradores; mantém o geral", async () => {
    const p = new FakePort();
    p.roles = new Set([R.community, R.clan, R.div1, R.sub1, R.admins]);
    await reconcileMember(rec({ desired: ["COMMUNITY"] }), deps(p).d);
    expect([...p.roles]).toEqual([R.community]);
  });
  it("recrutamento: com cargo de recrutamento e avaliação em andamento, NÃO adiciona o geral e remove o que houver", async () => {
    const p = new FakePort();
    p.roles = new Set([R.rec[1]!, R.community]);
    await reconcileMember(rec({ recruitment: "KEEP", desired: [] }), deps(p).d);
    expect(p.roles.has(R.community)).toBe(false);
    expect(p.roles.has(R.rec[1]!)).toBe(true);
  });
  it("resultado final remove os 5 cargos de recrutamento e restaura o geral quando a API manda", async () => {
    const p = new FakePort();
    p.roles = new Set([R.rec[0]!, R.rec[4]!]);
    await reconcileMember(rec({ recruitment: "REMOVE", desired: ["COMMUNITY"] }), deps(p).d);
    expect([...p.roles]).toEqual([R.community]);
  });
  it("sem identidade confirmada não age (nunca adivinha por nome)", async () => {
    await expect(
      reconcileMember(job("RECONCILE_MEMBER", { identity: "UNRESOLVED" }), deps(new FakePort()).d),
    ).rejects.toMatchObject({ code: "IDENTITY_UNRESOLVED" });
  });
  it("cargo sem ID configurado = CONFIG_MISSING (e nada é aplicado pela metade)", async () => {
    const p = new FakePort();
    await expect(reconcileMember(rec({ desired: ["COMMUNITY", "SUBADMIN:2"] }), deps(p).d)).rejects.toMatchObject({
      code: "CONFIG_MISSING",
    });
    expect(p.calls).toEqual([]);
  });
  it("hierarquia insuficiente = ROLE_HIERARCHY; pessoa fora do servidor = sucesso sem ação", async () => {
    const p = new FakePort();
    p.manage = false;
    await expect(reconcileMember(rec({ desired: ["COMMUNITY"] }), deps(p).d)).rejects.toMatchObject({
      code: "ROLE_HIERARCHY",
    });
    p.present = false;
    expect((await reconcileMember(rec({ desired: ["COMMUNITY"] }), deps(p).d)).note).toBe("fora do servidor");
  });
});

describe("expulsão de convidado reprovado", () => {
  it("expulsa só quem não tem NENHUM cargo interno/geral", async () => {
    const p = new FakePort();
    p.roles = new Set([R.rec[0]!]);
    expect(
      (
        await kickRecruitmentGuest(
          job("KICK_RECRUITMENT_GUEST", { identity: "CONFIRMED", discordUserId: U }),
          deps(p).d,
        )
      ).kicked,
    ).toBe(true);
    expect(p.calls).toEqual(["kick"]);
  });
  it("nunca expulsa quem tem 👥, clã, divisão ou administradores", async () => {
    for (const keep of [R.community, R.clan, R.div1, R.admins]) {
      const p = new FakePort();
      p.roles = new Set([keep]);
      const r = await kickRecruitmentGuest(
        job("KICK_RECRUITMENT_GUEST", { identity: "CONFIRMED", discordUserId: U }),
        deps(p).d,
      );
      expect(r.kicked).toBe(false);
      expect(p.calls).toEqual([]);
    }
  });
  it("sem identidade confirmada ou sem permissão de expulsar: erro, nunca ação", async () => {
    const p = new FakePort();
    p.kickable = false;
    await expect(
      kickRecruitmentGuest(job("KICK_RECRUITMENT_GUEST", { identity: "UNRESOLVED" }), deps(p).d),
    ).rejects.toMatchObject({ code: "IDENTITY_UNRESOLVED" });
    await expect(
      kickRecruitmentGuest(job("KICK_RECRUITMENT_GUEST", { identity: "CONFIRMED", discordUserId: U }), deps(p).d),
    ).rejects.toMatchObject({ code: "MISSING_PERMISSIONS" });
  });
});

describe("mensagens", () => {
  it("boas-vindas do servidor vai para o canal fixo do arquivo de IDs (sem tela manual)", async () => {
    const p = new FakePort();
    const { d } = deps(p);
    await execute(job("SEND_MESSAGE", {}, { template: "SERVER_WELCOME", discordUserId: U }), d);
    expect(p.sent[0]).toMatchObject({ ch: "500000000000000009", mention: U });
    expect(p.sent[0]!.content).toContain(`<@${U}>`);
  });
  it("boas-vindas do servidor sem canal no arquivo: CONFIG_MISSING, nunca adivinha", async () => {
    const { ids: sem } = parseIds({ ...raw, channels: {} }, G);
    await expect(
      execute(job("SEND_MESSAGE", {}, { template: "SERVER_WELCOME", discordUserId: U }), {
        port: new FakePort(),
        ids: sem,
      }),
    ).rejects.toMatchObject({ code: "CONFIG_MISSING" });
  });
  it("entrada no clã gera DUAS mensagens em DOIS canais; novo subadmin gera duas mensagens (divisão e chat dos subadmins)", async () => {
    const p = new FakePort();
    const { d } = deps(p);
    await execute(job("SEND_MESSAGE", {}, { template: "CLAN_WELCOME", discordUserId: U }), d);
    await execute(job("SEND_MESSAGE", {}, { template: "CLAN_WELCOME_2", discordUserId: U }), d);
    await execute(
      job("SUBADMIN_ROLE_NOTICE", {}, { template: "SUBADMIN_ROLE_NOTICE", discordUserId: U, divisionId: 1 }),
      d,
    );
    await execute(
      job("SUBADMIN_ROLE_NOTICE", {}, { template: "SUBADMIN_CHAT_NOTICE", discordUserId: U, divisionId: 1 }),
      d,
    );
    expect(p.sent.map((x) => x.ch)).toEqual([
      "500000000000000003",
      "500000000000000010",
      "500000000000000001",
      "500000000000000011",
    ]);
  });
  it("clã, divisão, administrador e subadmin vão para os canais certos, com UMA menção permitida", async () => {
    const p = new FakePort();
    const { d } = deps(p);
    await execute(job("SEND_MESSAGE", {}, { template: "CLAN_WELCOME", discordUserId: U }), d);
    await execute(job("SEND_MESSAGE", {}, { template: "DIVISION_WELCOME", discordUserId: U, divisionId: 1 }), d);
    await execute(job("ADMIN_ROLE_NOTICE", {}, { template: "ADMIN_ROLE_NOTICE", discordUserId: U }), d);
    await execute(
      job("SUBADMIN_ROLE_NOTICE", {}, { template: "SUBADMIN_ROLE_NOTICE", discordUserId: U, divisionId: 1 }),
      d,
    );
    expect(p.sent.map((s) => s.ch)).toEqual([
      "500000000000000003",
      "500000000000000001",
      "500000000000000004",
      "500000000000000001",
    ]);
    expect(p.sent.every((s) => s.mention === U)).toBe(true);
  });
  it("canal não configurado = CONFIG_MISSING (divisão 3 não existe no arquivo)", async () => {
    await expect(
      execute(
        job("SEND_MESSAGE", {}, { template: "DIVISION_WELCOME", discordUserId: U, divisionId: 3 }),
        deps(new FakePort()).d,
      ),
    ).rejects.toMatchObject({ code: "CONFIG_MISSING" });
  });
  it("aviso de cadastro: só código, apelido, UID e plataforma; sem nome, idade ou contato; sem formatação injetada", async () => {
    const p = new FakePort();
    await execute(
      job("REGISTRATION_NOTICE", {
        code: "7DS-C0007",
        nick: "**@everyone**",
        uid: "10000007",
        commPlatform: "DISCORD",
        at: "2026-11-29T00:00:00Z",
        name: "Fulano",
        whatsappNumber: "5511",
      }),
      deps(p).d,
    );
    const text = p.sent[0]!.content;
    expect(text).toContain("7DS-C0007");
    expect(text).not.toContain("Fulano");
    expect(text).not.toContain("5511");
    expect(text).not.toContain("@everyone");
    expect(p.sent[0]!.mention).toBeNull();
    expect(registrationNotice({})).toContain("—");
    expect(render("{usuario} {usuario}", null)).toBe("alguém alguém");
  });
});

describe("estrutura de divisão criada pelo bot", () => {
  it("cria, devolve os IDs e já passa a valer para cargo e mensagem da divisão nova", async () => {
    const p = new FakePort();
    const { ids: mine } = parseIds(raw, G);
    const d: ExecDeps = { port: p, ids: mine };
    const out = await execute(job("DIVISION_CREATE", {}, { divisionId: 7, name: "Alfa" }), d);
    expect(out).toMatchObject({ memberRoleId: "700000000000000004", subadminRoleId: "700000000000000005" });
    expect(p.created).toEqual([{ name: "Alfa", subadminChannelId: "500000000000000011" }]);
    expect(roleIdFor(mine, "DIVISION:7")).toBe("700000000000000004");
    expect(roleIdFor(mine, "SUBADMIN:7")).toBe("700000000000000005");
    await execute(job("SEND_MESSAGE", {}, { template: "DIVISION_WELCOME", discordUserId: U, divisionId: 7 }), d);
    expect(p.sent[0]!.ch).toBe("700000000000000002");
  });
  it("sem nome da divisão: CONFIG_MISSING e nada é criado", async () => {
    const p = new FakePort();
    await expect(execute(job("DIVISION_CREATE", {}, { divisionId: 7 }), deps(p).d)).rejects.toMatchObject({
      code: "CONFIG_MISSING",
    });
    expect(p.created).toEqual([]);
  });
  it("apaga a estrutura e esquece os IDs; sem IDs no payload não apaga nada", async () => {
    const p = new FakePort();
    const { ids: mine } = parseIds(raw, G);
    const d: ExecDeps = { port: p, ids: mine };
    const payload = {
      divisionId: 1,
      categoryId: "700000000000000001",
      chatChannelId: "700000000000000002",
      voiceChannelId: "700000000000000003",
      memberRoleId: "700000000000000004",
      subadminRoleId: "700000000000000005",
    };
    await execute(job("DIVISION_DELETE", {}, payload), d);
    expect(p.deleted).toEqual(["700000000000000001"]);
    expect(roleIdFor(mine, "DIVISION:1")).toBeNull();
    await expect(execute(job("DIVISION_DELETE", {}, { divisionId: 2 }), d)).rejects.toMatchObject({
      code: "CONFIG_MISSING",
    });
    expect(p.deleted).toHaveLength(1);
  });
  it("chaves de anotação (_comentario) e o exemplo sem divisões não geram divisão nem problema de divisão", () => {
    const { ids: x, problems } = parseIds({ ...raw, divisions: { _comentario: "só uma nota" } }, G);
    expect(Object.keys(x.divisions)).toEqual([]);
    expect(problems.join(" ")).not.toMatch(/divis/i);
  });
  it("divisões do D1 entram no mapa, e o arquivo (escrito à mão) vale por cima", () => {
    const { ids: mine } = parseIds(raw, G);
    mergeDivisionStructures(mine, [
      { divisionId: 9, memberRoleId: "700000000000000004", subadminRoleId: "700000000000000005" },
      { divisionId: 1, memberRoleId: "799999999999999999" },
    ]);
    expect(roleIdFor(mine, "DIVISION:9")).toBe("700000000000000004");
    expect(roleIdFor(mine, "DIVISION:1")).toBe(R.div1);
  });
});

describe("eventos do Gateway", () => {
  function setup() {
    const events: BotEvent[] = [];
    const removed: string[] = [];
    const api = {
      event: async (e: BotEvent) => {
        events.push(e);
        return { ok: true as const, value: null };
      },
    } as never;
    const h = createGatewayHandlers({
      api,
      ids,
      port: {
        removeRoles: async (_u: string, r: string[]) => {
          removed.push(...r);
        },
      },
    });
    return { events, removed, h };
  }
  const diff = (before: string[] | null, after: string[], o: Partial<{ guildId: string; bot: boolean }> = {}) => ({
    guildId: o.guildId ?? G,
    userId: U,
    bot: o.bot ?? false,
    before: before ? new Set(before) : null,
    after: new Set(after),
  });
  it("só GANHOS reais geram evento; quem já tinha o cargo não gera saudação", async () => {
    const { events, h } = setup();
    await h.onMemberUpdate(diff([R.community], [R.community, R.clan]));
    await h.onMemberUpdate(diff([R.community, R.clan], [R.community, R.clan]));
    expect(events).toEqual([{ type: "ROLE_GAINED", discordUserId: U, roleKey: "CLAN" }]);
  });
  it("cargo de recrutamento: registra se JÁ era do servidor e remove o geral (invariante)", async () => {
    const { events, removed, h } = setup();
    await h.onMemberUpdate(diff([R.community], [R.community, R.rec[2]!]));
    expect(events).toEqual([{ type: "RECRUITMENT_STARTED", discordUserId: U, hadCommunityRole: true }]);
    expect(removed).toEqual([R.community]);
  });
  it("entrada nova só com recrutamento: hadCommunityRole = false", async () => {
    const { events, h } = setup();
    await h.onMemberUpdate(diff([], [R.rec[0]!]));
    expect(events[0]).toMatchObject({ hadCommunityRole: false });
  });
  it("ignora bots, outro servidor, membro parcial sem cache e cargos desconhecidos; deduplica rajada", async () => {
    const { events, h } = setup();
    await h.onMemberUpdate(diff([], [R.clan], { bot: true }));
    await h.onMemberUpdate(diff([], [R.clan], { guildId: "999999999999999999" }));
    await h.onMemberUpdate(diff(null, [R.clan]));
    await h.onMemberUpdate(diff([], ["777777777777777777"]));
    expect(events).toEqual([]);
    await h.onMemberUpdate(diff([], [R.clan]));
    await h.onMemberUpdate(diff([], [R.clan]));
    expect(events).toHaveLength(1);
  });
});

describe("laço de tarefas", () => {
  function make(jobs: LeasedJob[], port = new FakePort(), over: { leaseOk?: boolean; completeOk?: boolean } = {}) {
    const log = { completed: [] as number[], failed: [] as Array<[number, string]>, beats: [] as string[] };
    const api = {
      leaseJobs: async () =>
        over.leaseOk === false ? { ok: false as const, status: 503 } : { ok: true as const, value: jobs },
      complete: async (id: number) => {
        log.completed.push(id);
        return over.completeOk === false ? { ok: false as const, status: 409 } : { ok: true as const, value: null };
      },
      fail: async (id: number, _t: string, code: string) => {
        log.failed.push([id, code]);
        return { ok: true as const, value: null };
      },
      heartbeat: async (h: { state: string }) => {
        log.beats.push(h.state);
        return { ok: true as const, value: null };
      },
    } as never;
    const silent = { info() {}, warn() {}, error() {} };
    const loop = createLoop({
      api,
      exec: deps(port).d,
      guildId: G,
      botId: "t",
      version: "t",
      startedAt: 1,
      idsProblems: [],
      log: silent,
    });
    return { loop, log, port };
  }
  it("executa e conclui; erros viram CÓDIGO fixo (sem texto livre) e a tarefa seguinte continua", async () => {
    const port = new FakePort();
    port.manage = false;
    const { loop, log } = make(
      [
        job("RECONCILE_MEMBER", {
          identity: "CONFIRMED",
          discordUserId: U,
          desired: ["COMMUNITY"],
          recruitment: "REMOVE",
        }),
        { ...job("REGISTRATION_NOTICE", { code: "7DS-C0001" }), id: 2 },
      ],
      port,
    );
    await loop.tick();
    expect(log.failed).toEqual([[1, "ROLE_HIERARCHY"]]);
    expect(log.completed).toEqual([2]);
  });
  it("API fora do ar: não explode e não executa nada", async () => {
    const { loop, log } = make([job("REGISTRATION_NOTICE")], new FakePort(), { leaseOk: false });
    expect(await loop.tick()).toBe(-1);
    expect(log.completed).toEqual([]);
  });
  it("heartbeat reflete DEGRADED quando faltam IDs", async () => {
    const log: string[] = [];
    const api = {
      heartbeat: async (h: { state: string }) => {
        log.push(h.state);
        return { ok: true as const, value: null };
      },
    } as never;
    const loop = createLoop({
      api,
      exec: deps(new FakePort()).d,
      guildId: G,
      botId: "t",
      version: "t",
      startedAt: 1,
      idsProblems: ["roles.clan"],
      log: { info() {}, warn() {}, error() {} },
    });
    await loop.beat();
    expect(log).toEqual(["DEGRADED"]);
  });
  it("espera entre buscas: 500 ms com tarefas, ociosa adaptativa com teto, backoff com erro", () => {
    expect(nextDelayMs(3, 99, 0, 5_000, 15_000)).toBe(500);
    expect([0, 5, 6, 11, 12, 100].map((k) => nextDelayMs(0, k, 0, 5_000, 15_000))).toEqual([
      5_000, 5_000, 10_000, 10_000, 15_000, 15_000,
    ]);
    expect([1, 2, 3, 4, 9].map((f) => nextDelayMs(-1, 0, f, 5_000, 15_000))).toEqual([
      10_000, 20_000, 40_000, 60_000, 60_000,
    ]);
  });
  it("run(): sem tarefas a espera cresce até o teto e o batimento respeita o intervalo; parar envia STOPPING", async () => {
    const beats: string[] = [];
    let polls = 0;
    const waits: number[] = [];
    let t = 0;
    const ref: { loop?: { stop(): void } } = {};
    const api = {
      leaseJobs: async () => {
        polls++;
        return { ok: true as const, value: [] };
      },
      heartbeat: async (h: { state: string }) => {
        beats.push(h.state);
        return { ok: true as const, value: null };
      },
    } as never;
    const loop = createLoop({
      api,
      exec: deps(new FakePort()).d,
      guildId: G,
      botId: "t",
      version: "t",
      startedAt: 1,
      idsProblems: [],
      log: { info() {}, warn() {}, error() {} },
      random: () => 0.5,
      now: () => t,
      sleep: async (ms) => {
        waits.push(ms);
        t += ms;
        if (waits.length >= 14) ref.loop?.stop();
      },
    });
    ref.loop = loop;
    await loop.run();
    expect(polls).toBe(14);
    expect(waits.slice(0, 6).every((w) => w === 5_000)).toBe(true);
    expect(waits[6]).toBe(10_000);
    expect(Math.max(...waits)).toBe(15_000);
    // 45 s de intervalo: o 1º no início, os seguintes só depois de ≥45 s (nunca a cada volta)
    expect(beats.slice(0, -1).every((b) => b === "READY")).toBe(true);
    expect(beats.at(-1)).toBe("STOPPING");
    expect(beats.length).toBeLessThan(polls);
  });
  it("mapError: códigos do Discord e erros de rede viram códigos estáveis", () => {
    expect(mapError({ code: 50013 })).toBe("MISSING_PERMISSIONS");
    expect(mapError({ code: 10007 })).toBe("UNKNOWN_MEMBER");
    expect(mapError({ status: 429 })).toBe("RATE_LIMITED");
    expect(mapError({ code: "ECONNRESET" })).toBe("NETWORK");
    expect(mapError(new Error("boom com token abc"))).toBe("UNKNOWN");
  });
});

describe("/vincular e cliente da API", () => {
  const apiWith = (status: number, body: unknown = {}) =>
    createApiV2(
      { apiUrl: "https://site.example", botApiKey: "k" },
      (async () => new Response(JSON.stringify(body), { status })) as typeof fetch,
    );
  it("código malformado nem chega à API; respostas viram mensagens amigáveis", async () => {
    let calls = 0;
    const api = {
      completeLink: async () => {
        calls++;
        return { ok: true as const, value: { code: "x" } };
      },
    } as never;
    expect(await handleLink(api, U, "abc")).toContain("inválido");
    expect(await handleLink(api, U, "ab1c2d3e")).toContain("inválido"); // 1 não existe no alfabeto
    expect(calls).toBe(0);
    expect(await handleLink(api, U, " abcdefgh ")).toContain("vinculado");
    for (const [status, frag] of [
      [429, "tentativas"],
      [409, "já está vinculado"],
      [400, "expirado"],
      [403, "indisponível"],
      [500, "Tente novamente"],
    ] as const)
      expect(await handleLink(apiWith(status), U, "ABCDEFGH")).toContain(frag);
  });
  it("cliente envia Bearer, nunca devolve corpo cru e converte falha de rede em status 0", async () => {
    const seen: Array<{ url: string; auth: string | null }> = [];
    const f = (async (url: string, init: RequestInit) => {
      seen.push({ url, auth: new Headers(init.headers).get("authorization") });
      return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const api = createApiV2({ apiUrl: "https://site.example", botApiKey: "segredo" }, f);
    const r = await api.leaseJobs(10, "bot 1");
    expect(r).toEqual({ ok: true, value: [] });
    expect(seen[0]).toEqual({
      url: "https://site.example/api/bot/discord/jobs?limit=10&botId=bot%201",
      auth: "Bearer segredo",
    });
    const down = createApiV2({ apiUrl: "https://site.example", botApiKey: "k" }, (async () => {
      throw new Error("rede");
    }) as typeof fetch);
    expect(await down.complete(1, "tok-12345678")).toEqual({ ok: false, status: 0 });
  });
});
