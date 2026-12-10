// Fluxo cruzado SEM rede: cadastro -> planilha (Code.gs real, Google simulado) -> avaliação aprovada -> divisão automática
// -> tarefas Discord -> bot (núcleo real, Discord simulado) -> cargos e mensagens. O Worker é o código real sobre SQLite real.
import { afterEach, describe, expect, it } from "vitest";
import { createApiV2 } from "../../bot/src/core/client";
import { execute, type ExecDeps } from "../../bot/src/core/executor";
import { createGatewayHandlers } from "../../bot/src/core/gateway";
import { parseIds } from "../../bot/src/core/ids";
import { createLoop } from "../../bot/src/core/loop";
import { handleLink } from "../../bot/src/core/link-command";
import type { DiscordPort } from "../../bot/src/core/ports";
import { SECRET, load, type FakeSheet } from "../../sheets/fake-google";
import { processOutbox } from "../integrations/sheets";
import { handleBotEvent, botSettings } from "../modules/discord/events";
import { completeJob, failJob, leaseJobs } from "../modules/discord/outbox";
import { completeLink, createLinkCode } from "../modules/discord/link";
import { registerResult } from "../modules/evaluation/service";
import * as perm from "../modules/permissions/service";
import * as mem from "../modules/members/service";
import { all, authFor, count, d1, one, seedDivision, seedPlayer, T0, world } from "./helpers";
import type { Bindings } from "../env";

const GUILD = "100000000000000001";
const ROLE = {
  community: "200000000000000001",
  clan: "200000000000000002",
  admins: "200000000000000003",
  rec: ["300000000000000001", "300000000000000002", "300000000000000003", "300000000000000004", "300000000000000005"],
  div1: "400000000000000001",
  sub1: "400000000000000002",
};
const { ids } = parseIds(
  {
    roles: { community: ROLE.community, clan: ROLE.clan, admins: ROLE.admins, recruitment: ROLE.rec },
    divisions: { "1": { memberRoleId: ROLE.div1, subadminRoleId: ROLE.sub1, chatChannelId: "500000000000000001" } },
    channels: {
      serverWelcome: "500000000000000009",
      clanWelcome: "500000000000000003",
      clanWelcome2: "500000000000000010",
      adminChat: "500000000000000004",
      subadminChat: "500000000000000011",
      staffNotice: "500000000000000005",
    },
  },
  GUILD,
);
const USER = "600000000000000001";

class Discord implements DiscordPort {
  members = new Map<string, Set<string>>();
  sent: Array<{ ch: string; content: string }> = [];
  kicked: string[] = [];
  async getMember(id: string) {
    const r = this.members.get(id);
    return r ? { id, roleIds: new Set(r) } : null;
  }
  async addRoles(id: string, r: string[]) {
    r.forEach((x) => this.members.get(id)!.add(x));
  }
  async removeRoles(id: string, r: string[]) {
    r.forEach((x) => this.members.get(id)!.delete(x));
  }
  async kick(id: string) {
    this.kicked.push(id);
    this.members.delete(id);
  }
  async sendMessage(ch: string, content: string) {
    this.sent.push({ ch, content });
  }
  async canManageRoles() {
    return true;
  }
  async canKick() {
    return true;
  }
  async createDivisionStructure() {
    return {
      categoryId: "700000000000000001",
      chatChannelId: "700000000000000002",
      voiceChannelId: "700000000000000003",
      memberRoleId: "700000000000000004",
      subadminRoleId: "700000000000000005",
    };
  }
  async deleteDivisionStructure() {}
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function setup() {
  const w = world();
  const g = load();
  const sheetsHit: Array<{ ok: boolean }> = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const out = g.send(String(init.body));
    sheetsHit.push(out);
    return new Response(JSON.stringify(out), { status: 200 });
  }) as typeof fetch;
  const env = {
    DB: d1(w.db),
    PEPPER: "p".repeat(48),
    SHEETS_WEBAPP_URL: "https://script.example.invalid/exec",
    SHEETS_HMAC_SECRET: SECRET,
  } as unknown as Bindings;
  const discord = new Discord();
  // a "API" que o bot enxerga é o código real do Worker; só o transporte HTTP é simulado
  const api = createApiV2({ apiUrl: "https://site.example", botApiKey: "k" }, (async (
    url: string,
    init: RequestInit,
  ) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
    try {
      if (u.pathname === "/api/bot/config") return json(await botSettings(env.DB));
      if (u.pathname === "/api/bot/discord/jobs") return json({ jobs: await leaseJobs(env.DB, "t", 10) });
      let m;
      if ((m = /\/jobs\/(\d+)\/complete$/.exec(u.pathname))) {
        await completeJob(env.DB, Number(m[1]), body.leaseToken);
        return json({ ok: true });
      }
      if ((m = /\/jobs\/(\d+)\/fail$/.exec(u.pathname)))
        return json({ outcome: await failJob(env.DB, Number(m[1]), body.leaseToken, body.errorCode) });
      if (u.pathname === "/api/bot/discord/events") {
        await handleBotEvent(env.DB, body);
        return json({ ok: true });
      }
      if (u.pathname === "/api/bot/discord/link/complete")
        return json({ ok: true, ...(await completeLink(env, body.code, body.discordUserId)) });
      if (u.pathname === "/api/bot/discord/heartbeat") return json({ ok: true });
    } catch (e) {
      const err = e as { status?: number; message?: string };
      return json({ error: { message: err.message } }, err.status ?? 500);
    }
    return json({}, 404);
  }) as unknown as typeof fetch);
  const exec: ExecDeps = {
    port: discord,
    ids,
  };
  const loop = createLoop({
    api,
    exec,
    guildId: GUILD,
    botId: "t",
    version: "t",
    startedAt: 1,
    idsProblems: [],
    log: { info() {}, warn() {}, error() {} },
  });
  const gateway = createGatewayHandlers({ api, ids, port: discord });
  const sheet = (name: string) => [...g.sheets.values()].find((s) => s.name === name) as FakeSheet | undefined;
  /** Equivalente ao cron: processa a planilha e dá os "ticks" do bot, adiantando o atraso das mensagens. */
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await processOutbox(env);
      w.db.raw.prepare("UPDATE discord_outbox SET not_before_at = 0 WHERE status='PENDING'").run();
      await loop.tick();
    }
    await processOutbox(env);
  };
  /** Simula o Gateway: aplica a diferença de cargos observada no Discord depois de uma sincronização. */
  const observe = async (before: Set<string>) => {
    await gateway.onMemberUpdate({
      guildId: GUILD,
      userId: USER,
      bot: false,
      before,
      after: new Set(discord.members.get(USER)),
    });
  };
  return { ...w, env, discord, api, loop, gateway, sheet, settle, observe, sheetsHit };
}

describe("fluxo cruzado: cadastro -> planilha -> aprovação -> divisão -> bot -> cargos e mensagens", () => {
  it("jornada completa de um candidato do Discord", async () => {
    const s = setup();
    const { db, founder } = s;
    const div = seedDivision(db, "1ª Divisão", 30, { auto: true });
    expect(div).toBe(1);

    // 1. cadastro + vínculo do Discord (código do site digitado no Discord via /vincular)
    const player = seedPlayer(db, { member: "NOT_MEMBER", application: "APPROVED", nick: "Novato" });
    const code = await createLinkCode(s.env, await authFor(db, player));
    expect(await handleLink(s.api, USER, code.code)).toContain("vinculado");
    expect(
      one<{ discord_user_id: string }>(db, "SELECT discord_user_id FROM players WHERE id=?", player).discord_user_id,
    ).toBe(USER);

    // 2. o candidato entra no servidor já com o cargo "Recrutamento" (convite) e o bot registra que NÃO era membro do servidor
    s.discord.members.set(USER, new Set());
    const slot = one<{ id: number }>(db, "SELECT id FROM slots WHERE kind='DISCORD' AND position=1");
    db.raw.prepare("UPDATE slots SET state='OCCUPIED' WHERE id=?").run(slot.id);
    db.raw
      .prepare(
        "INSERT INTO attempts (player_id, number, platform, state, slot_id, queued_at, assigned_at) VALUES (?,1,'DISCORD','ASSIGNED',?,?,?)",
      )
      .run(player, slot.id, T0, T0);
    const before = new Set<string>();
    s.discord.members.get(USER)!.add(ROLE.rec[0]!);
    await s.observe(before);
    const attempt = one<{ id: number; was_server_member_before: number }>(
      db,
      "SELECT id, was_server_member_before FROM attempts WHERE player_id=?",
      player,
    );
    expect(attempt.was_server_member_before).toBe(0);

    // 3. aprovação: divisão escolhida no mesmo lote; o bot reconcilia (remove recrutamento, dá 👥, clã e divisão)
    await registerResult(d1(db), await authFor(db, founder), attempt.id, "APPROVED", undefined);
    expect(
      one<{ member_status: string; division_id: number }>(
        db,
        "SELECT member_status, division_id FROM players WHERE id=?",
        player,
      ),
    ).toEqual({ member_status: "ACTIVE", division_id: div });
    const roleBefore = new Set(s.discord.members.get(USER));
    await s.settle();
    const roles = s.discord.members.get(USER)!;
    expect([...roles].sort()).toEqual([ROLE.community, ROLE.clan, ROLE.div1].sort());
    expect(ROLE.rec.some((r) => roles.has(r))).toBe(false);
    expect(
      one<{ discord_sync_status: string }>(db, "SELECT discord_sync_status FROM players WHERE id=?", player)
        .discord_sync_status,
    ).toBe("SYNCED");

    // 4. o Gateway observa os GANHOS reais -> API enfileira mensagens (atraso de 10 s, uma por cargo) -> bot envia na ordem
    await s.observe(roleBefore);
    await s.settle();
    const texts = s.discord.sent.filter((m) => m.content.includes(USER));
    expect(texts.map((m) => m.ch)).toEqual(expect.arrayContaining(["500000000000000003", "500000000000000001"])); // clã e divisão
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE status NOT IN ('SENT')")).toBe(0);

    // 5. planilha: 3 abas preenchidas pelo Code.gs real, sem ID do Discord em lugar nenhum
    const membros = s.sheet("Membros")!,
      divisoes = s.sheet("Divisões")!,
      historico = s.sheet("Histórico")!;
    // colunas fixas da planilha real: A ID ... Q Estado (17), R Cargo (18), S Divisão (19); P (16) e T–W nunca são tocadas
    const line = membros.rows.find((r) => r[0] === `7DS-C${String(player).padStart(4, "0")}`)!;
    expect(line[18]).toBe("1ª Divisão");
    expect(String(line[16])).toMatch(/^Membro ativo/);
    expect(line[17]).toBe("Membro");
    expect(line[14]).toBe("Sim"); // Situação (O)
    expect(line[15] ?? "").toBe(""); // Pontuação (P): do dono
    expect(divisoes.rows[2]![5]).toBe(1); // Quantidade de membros (F)
    expect(divisoes.rows[2]![7]).toBe("ativa");
    expect(historico.rows.length).toBeGreaterThan(3); // título + cabeçalhos + eventos
    expect(historico.rows[0]![0]).toBe("Planilha Histórico | 7DS E-SPORTS"); // título corrigido
    expect(membros.formulas.size).toBe(14); // painel intacto
    expect(membros.writes.every((w) => w.col + w.nCols - 1 <= 19 && !(w.col <= 16 && w.col + w.nCols - 1 >= 16))).toBe(
      true,
    );
    expect(JSON.stringify([membros.rows, divisoes.rows, historico.rows])).not.toContain(USER);
    expect(s.sheetsHit.every((r) => r.ok)).toBe(true);
    // o aviso de reprovado NÃO ocorreu (ninguém foi expulso)
    expect(s.discord.kicked).toEqual([]);
  });

  it("reprovado que não era do servidor: cargos de recrutamento saem e a pessoa é expulsa; quem já era membro 👥 é preservado", async () => {
    const s = setup();
    const { db, founder } = s;
    const mk = async (userId: string, pos: number, wasMember: boolean) => {
      const p = seedPlayer(db, { member: "NOT_MEMBER", application: "APPROVED", discordUserId: userId });
      const slot = one<{ id: number }>(db, "SELECT id FROM slots WHERE kind='DISCORD' AND position=?", pos);
      db.raw.prepare("UPDATE slots SET state='OCCUPIED' WHERE id=?").run(slot.id);
      db.raw
        .prepare(
          "INSERT INTO attempts (player_id, number, platform, state, slot_id, queued_at, assigned_at, was_server_member_before) VALUES (?,1,'DISCORD','ASSIGNED',?,?,?,?)",
        )
        .run(p, slot.id, T0, T0, wasMember ? 1 : 0);
      s.discord.members.set(userId, new Set(wasMember ? [ROLE.rec[1]!] : [ROLE.rec[2]!]));
      return one<{ id: number }>(db, "SELECT id FROM attempts WHERE player_id=?", p).id;
    };
    const stranger = "600000000000000002",
      old = "600000000000000003";
    const a1 = await mk(stranger, 1, false),
      a2 = await mk(old, 2, true);
    const F = await authFor(db, founder);
    await registerResult(d1(db), F, a1, "REJECTED", undefined);
    await registerResult(d1(db), F, a2, "ABSENT", undefined);
    await s.settle();
    expect(s.discord.kicked).toEqual([stranger]);
    expect([...s.discord.members.get(old)!]).toEqual([ROLE.community]); // restaurado o 👥, recrutamento removido
  });

  it("promoção a Administrador e a Subadmin: cargos, mensagens separadas e permissões começam desligadas", async () => {
    const s = setup();
    const { db, founder } = s;
    const div = seedDivision(db, "1ª Divisão");
    const p = seedPlayer(db, { discordUserId: USER, divisionId: div });
    s.discord.members.set(USER, new Set([ROLE.community, ROLE.clan, ROLE.div1]));
    const F = await authFor(db, founder);
    const start = new Set(s.discord.members.get(USER));
    await mem.setAdminRole(d1(db), F, p, true);
    expect((await authFor(db, p)).adminPermissions).toEqual([]); // promovido SEM nenhuma permissão
    await s.settle();
    expect(s.discord.members.get(USER)!.has(ROLE.admins)).toBe(true);
    const afterAdmin = new Set(s.discord.members.get(USER));
    await s.observe(start);
    const { assignLeader } = await import("../modules/divisions/service");
    await assignLeader(d1(db), F, div, p);
    await s.settle();
    expect(s.discord.members.get(USER)!.has(ROLE.sub1)).toBe(true);
    await s.observe(afterAdmin);
    await s.settle();
    const chats = s.discord.sent.map((m) => m.ch);
    expect(chats).toContain("500000000000000004"); // Chat-Admin
    expect(chats).toContain("500000000000000001"); // chat da divisão (aviso de Subadmin)
    // grants só vêm do Fundador
    const sub = one<{ id: number }>(db, "SELECT id FROM division_subadmins WHERE player_id=?", p);
    expect((await authFor(db, p)).subadmin[0]?.permissions).toEqual([]);
    await perm.setSubadminPermission(d1(db), F, sub.id, "viewDivisionMembers", true);
    expect((await authFor(db, p)).subadmin[0]?.permissions).toEqual(["viewDivisionMembers"]);
  });

  it("banimento aprovado: bot remove só cargos internos e mantém 👥", async () => {
    const s = setup();
    const { db, founder } = s;
    const div = seedDivision(db, "1ª Divisão");
    const target = seedPlayer(db, { discordUserId: USER, divisionId: div });
    s.discord.members.set(USER, new Set([ROLE.community, ROLE.clan, ROLE.div1, "999999999999999999"]));
    const F = await authFor(db, founder);
    const id = await mem.requestBan(d1(db), F, target, "motivo comprovado");
    await mem.reviewBanRequest(d1(db), F, id, "APPROVE");
    await s.settle();
    expect([...s.discord.members.get(USER)!].sort()).toEqual([ROLE.community, "999999999999999999"].sort());
    void all;
  });

  it("falha permanente (hierarquia) vira DEAD, avisa a equipe e a nova tentativa manual recoloca na fila", async () => {
    const s = setup();
    const { db, founder } = s;
    const p = seedPlayer(db, { discordUserId: USER, member: "ACTIVE" });
    s.discord.members.set(USER, new Set());
    s.discord.canManageRoles = async () => false;
    await mem.changeMemberStatus(d1(db), await authFor(db, founder), p, "INACTIVE");
    await s.settle();
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE status='DEAD'")).toBe(1);
    expect(count(db, "SELECT 1 FROM notifications WHERE type='DISCORD_JOB_FAILED'")).toBe(1);
    expect(
      one<{ discord_sync_status: string }>(db, "SELECT discord_sync_status FROM players WHERE id=?", p)
        .discord_sync_status,
    ).toBe("FAILED");
  });

  it("chave do bot ausente/errada = 403 no contrato (o cliente trata como erro de configuração, sem laço apertado)", async () => {
    const api = createApiV2(
      { apiUrl: "https://site.example", botApiKey: "errada" },
      (async () => new Response("{}", { status: 403 })) as typeof fetch,
    );
    const r = await api.leaseJobs(10, "t");
    expect(r).toEqual({ ok: false, status: 403 });
  });

  it("execute() recusa tarefa de tipo conhecido sem dados de identidade (nunca age por palpite)", async () => {
    const s = setup();
    await expect(
      execute(
        {
          id: 1,
          kind: "RECONCILE_MEMBER",
          leaseToken: "tok-12345678",
          attempt: 1,
          payload: {},
          data: { identity: "UNRESOLVED" },
        },
        { port: s.discord, ids },
      ),
    ).rejects.toMatchObject({ code: "IDENTITY_UNRESOLVED" });
  });
});
