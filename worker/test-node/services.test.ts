import { describe, expect, it } from "vitest";
import { registerResult } from "../modules/evaluation/service";
import * as div from "../modules/divisions/service";
import * as mem from "../modules/members/service";
import * as perm from "../modules/permissions/service";
import { allocateStmts, pickDivision } from "../modules/divisions/service";
import { runBatch } from "../db/raw";
import { FakeD1 } from "./d1-shim";
import {
  all,
  authFor,
  count,
  d1,
  grantDefault,
  leader,
  one,
  override,
  seedDivision,
  seedPlayer,
  T0,
  world,
} from "./helpers";

/** Candidato com tentativa ASSIGNED numa vaga do Discord. */
function candidate(
  db: FakeD1,
  platform: "DISCORD" | "WHATSAPP" = "DISCORD",
  slotPos = 1,
): { playerId: number; attemptId: number } {
  const playerId = seedPlayer(db, { member: "NOT_MEMBER", application: "APPROVED" });
  const slot = one<{ id: number }>(db, "SELECT id FROM slots WHERE kind = ? AND position = ?", platform, slotPos);
  db.raw.prepare("UPDATE slots SET state='OCCUPIED' WHERE id=?").run(slot.id);
  db.raw
    .prepare(
      "INSERT INTO attempts (player_id, number, platform, state, slot_id, queued_at, assigned_at) VALUES (?,1,?,'ASSIGNED',?,?,?)",
    )
    .run(playerId, platform, slot.id, T0, T0);
  return { playerId, attemptId: one<{ id: number }>(db, "SELECT id FROM attempts WHERE player_id=?", playerId).id };
}

describe("aprovação na avaliação: divisão no mesmo lote", () => {
  it("vai para a divisão com menos membros, vira ACTIVE e agenda reconciliação só se houver Discord vinculado", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "1ª"),
      b = seedDivision(db, "2ª");
    for (let i = 0; i < 3; i++) seedPlayer(db, { divisionId: a });
    seedPlayer(db, { divisionId: b });
    const c = candidate(db);
    db.raw.prepare("UPDATE players SET discord_user_id='123456789012345678' WHERE id=?").run(c.playerId);
    await registerResult(d1(db), await authFor(db, founder), c.attemptId, "APPROVED", undefined);
    const p = one<Record<string, unknown>>(
      db,
      "SELECT member_status, division_id, integration_status FROM players WHERE id=?",
      c.playerId,
    );
    expect(p["member_status"]).toBe("ACTIVE");
    expect(p["division_id"]).toBe(b);
    expect(
      one<{ last_division_id: number }>(db, "SELECT last_division_id FROM division_allocation_state").last_division_id,
    ).toBe(b);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='RECONCILE_MEMBER' AND player_id=?", c.playerId)).toBe(1);
    expect(count(db, "SELECT 1 FROM events WHERE type='DIVISION_ALLOCATED' AND player_id=?", c.playerId)).toBe(1);
    expect(count(db, "SELECT 1 FROM events WHERE type='MEMBER_CREATED' AND player_id=?", c.playerId)).toBe(1);
  });

  it("sem Discord vinculado não cria tarefa de reconciliação", async () => {
    const { db, founder } = world();
    seedDivision(db, "1ª");
    const c = candidate(db);
    await registerResult(d1(db), await authFor(db, founder), c.attemptId, "APPROVED", undefined);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='RECONCILE_MEMBER'")).toBe(0);
  });

  it("empates: rodízio determinístico entre aprovações sucessivas", async () => {
    const { db, founder } = world();
    const ids = [seedDivision(db, "A"), seedDivision(db, "B"), seedDivision(db, "C")];
    const got: number[] = [];
    for (let i = 0; i < 6; i++) {
      const c = candidate(db, "DISCORD", 1);
      await registerResult(d1(db), await authFor(db, founder), c.attemptId, "APPROVED", undefined);
      db.raw.prepare("UPDATE slots SET state='AVAILABLE' WHERE kind='DISCORD' AND position=1").run();
      got.push(one<{ division_id: number }>(db, "SELECT division_id FROM players WHERE id=?", c.playerId).division_id);
    }
    expect(got).toEqual([...ids, ...ids]);
  });

  it("sem divisão elegível: segue NOT_MEMBER, entra na fila, aprovado NUNCA vira ACTIVE sem divisão e a equipe é avisada", async () => {
    const { db, founder } = world();
    seedDivision(db, "Fechada", 30, { auto: false });
    const c = candidate(db);
    await registerResult(d1(db), await authFor(db, founder), c.attemptId, "APPROVED", undefined);
    const p = one<Record<string, unknown>>(db, "SELECT member_status, division_id FROM players WHERE id=?", c.playerId);
    expect(p["member_status"]).toBe("NOT_MEMBER");
    expect(p["division_id"]).toBeNull();
    expect(count(db, "SELECT 1 FROM division_waitlist WHERE player_id=? AND state='WAITING'", c.playerId)).toBe(1);
    expect(count(db, "SELECT 1 FROM notifications WHERE type='APPROVED_WITHOUT_DIVISION'")).toBe(1);
    expect(count(db, "SELECT 1 FROM events WHERE type='DIVISION_WAITLISTED'")).toBe(1);
  });

  it("interruptor global de distribuição automática desligado: ninguém é alocado sozinho", async () => {
    const { db, founder } = world();
    seedDivision(db, "A");
    db.raw.prepare("UPDATE settings SET auto_allocation_enabled=0").run();
    const c = candidate(db);
    await registerResult(d1(db), await authFor(db, founder), c.attemptId, "APPROVED", undefined);
    expect(
      one<{ member_status: string }>(db, "SELECT member_status FROM players WHERE id=?", c.playerId).member_status,
    ).toBe("NOT_MEMBER");
  });

  it("fila de espera é FIFO e só processa quando surge vaga/ativação (tudo atômico)", async () => {
    const { db, founder } = world();
    const closed = seedDivision(db, "A", 1, { auto: true });
    seedPlayer(db, { divisionId: closed }); // lotada
    const c1 = candidate(db, "DISCORD", 1),
      c2 = candidate(db, "DISCORD", 2);
    await registerResult(d1(db), await authFor(db, founder), c1.attemptId, "APPROVED", undefined);
    await registerResult(d1(db), await authFor(db, founder), c2.attemptId, "APPROVED", undefined);
    expect(await div.processWaitlist(d1(db), null)).toBe(0);
    db.raw.prepare("UPDATE divisions SET capacity = 2 WHERE id=?").run(closed);
    expect(await div.processWaitlist(d1(db), null)).toBe(1);
    expect(
      one<{ member_status: string }>(db, "SELECT member_status FROM players WHERE id=?", c1.playerId).member_status,
    ).toBe("ACTIVE"); // o mais antigo primeiro
    expect(
      one<{ member_status: string }>(db, "SELECT member_status FROM players WHERE id=?", c2.playerId).member_status,
    ).toBe("NOT_MEMBER");
    expect(count(db, "SELECT 1 FROM division_waitlist WHERE state='ASSIGNED'")).toBe(1);
  });

  it("reprovado não vira membro nem entra na fila; Discord sem vínculo abre pendência de identidade", async () => {
    const { db, founder } = world();
    seedDivision(db, "A");
    const c = candidate(db);
    await registerResult(d1(db), await authFor(db, founder), c.attemptId, "REJECTED", "nota");
    expect(
      one<{ member_status: string }>(db, "SELECT member_status FROM players WHERE id=?", c.playerId).member_status,
    ).toBe("NOT_MEMBER");
    expect(count(db, "SELECT 1 FROM division_waitlist")).toBe(0);
    expect(count(db, "SELECT 1 FROM notifications WHERE type='DISCORD_IDENTITY_PENDING'")).toBe(1);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='KICK_RECRUITMENT_GUEST'")).toBe(0);
  });

  it("reprovado, vinculado e que NÃO era do servidor antes: agenda expulsão; se já era, não expulsa", async () => {
    const { db, founder } = world();
    const x = candidate(db, "DISCORD", 1);
    db.raw.prepare("UPDATE players SET discord_user_id='111111111111111111' WHERE id=?").run(x.playerId);
    db.raw.prepare("UPDATE attempts SET was_server_member_before=0 WHERE id=?").run(x.attemptId);
    const y = candidate(db, "DISCORD", 2);
    db.raw.prepare("UPDATE players SET discord_user_id='222222222222222222' WHERE id=?").run(y.playerId);
    db.raw.prepare("UPDATE attempts SET was_server_member_before=1 WHERE id=?").run(y.attemptId);
    const f = await authFor(db, founder);
    await registerResult(d1(db), f, x.attemptId, "REJECTED", undefined);
    await registerResult(d1(db), f, y.attemptId, "ABSENT", undefined);
    expect(
      count(db, "SELECT 1 FROM discord_outbox WHERE kind='KICK_RECRUITMENT_GUEST' AND player_id=?", x.playerId),
    ).toBe(1);
    expect(
      count(db, "SELECT 1 FROM discord_outbox WHERE kind='KICK_RECRUITMENT_GUEST' AND player_id=?", y.playerId),
    ).toBe(0);
  });

  it("resultado duplicado/concorrente: segunda chamada recebe STATE_CHANGED e nada muda", async () => {
    const { db, founder } = world();
    seedDivision(db, "A");
    const c = candidate(db);
    const f = await authFor(db, founder);
    await registerResult(d1(db), f, c.attemptId, "APPROVED", undefined);
    await expect(registerResult(d1(db), f, c.attemptId, "APPROVED", undefined)).rejects.toMatchObject({
      code: "STATE_CHANGED",
    });
    expect(count(db, "SELECT 1 FROM players WHERE division_id IS NOT NULL")).toBe(1);
  });

  it("cursor/lotação mudou entre a leitura e a gravação: a guarda recusa (STATE_CHANGED), sem estourar a capacidade", async () => {
    const { db } = world();
    const a = seedDivision(db, "A", 1);
    const p1 = seedPlayer(db, { member: "NOT_MEMBER" });
    const pick = await pickDivision(d1(db));
    expect(pick.division?.id).toBe(a);
    seedPlayer(db, { divisionId: a }); // outra aprovação ocupou a única vaga depois da leitura
    await expect(
      runBatch(
        d1(db),
        allocateStmts({ playerId: p1, divisionId: a, last: pick.last, at: T0, actorId: null, becomesMember: true }),
      ),
    ).rejects.toMatchObject({ code: "STATE_CHANGED" });
    expect(
      one<{ division_id: number | null }>(db, "SELECT division_id FROM players WHERE id=?", p1).division_id,
    ).toBeNull();
  });
});

describe("divisões: líderes, desativação, revisão de liderança", () => {
  it("só o Fundador designa; máximo 2; Fundador pode designar a si mesmo; banido não", async () => {
    const { db, founder } = world();
    const d = seedDivision(db, "A");
    const [p1, p2, p3] = [seedPlayer(db), seedPlayer(db), seedPlayer(db)] as [number, number, number];
    const F = await authFor(db, founder);
    await div.assignLeader(d1(db), F, d, p1);
    await div.assignLeader(d1(db), F, d, founder);
    await expect(div.assignLeader(d1(db), F, d, p3)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(div.assignLeader(d1(db), await authFor(db, p2), d, p3)).rejects.toMatchObject({ code: "FORBIDDEN" });
    db.raw.prepare("UPDATE players SET member_status='BANNED' WHERE id=?").run(p2);
    await div.removeLeader(d1(db), F, d, p1);
    await expect(div.assignLeader(d1(db), F, d, p2)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("designar NÃO muda a divisão principal nem a contagem de membros da divisão", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B");
    const p = seedPlayer(db, { divisionId: a });
    await div.assignLeader(d1(db), await authFor(db, founder), b, p);
    expect(one<{ division_id: number }>(db, "SELECT division_id FROM players WHERE id=?", p).division_id).toBe(a);
    expect(count(db, "SELECT 1 FROM players WHERE division_id=?", b)).toBe(0);
  });

  it("remover o último líder gera alerta 'sem Subadmin' para o Fundador; designar de novo resolve o aviso", async () => {
    const { db, founder } = world();
    const d = seedDivision(db, "A");
    const p = seedPlayer(db);
    const F = await authFor(db, founder);
    await div.assignLeader(d1(db), F, d, p);
    await div.removeLeader(d1(db), F, d, p);
    expect(count(db, "SELECT 1 FROM notifications WHERE type='DIVISION_WITHOUT_LEADER'")).toBe(1);
    expect(
      count(db, "SELECT 1 FROM notification_recipients WHERE recipient_player_id=? AND resolved_at IS NULL", founder),
    ).toBe(1);
    await div.assignLeader(d1(db), F, d, p);
    expect(count(db, "SELECT 1 FROM notification_recipients WHERE resolved_at IS NULL")).toBe(0);
    const view = await div.listDivisions(d1(db), F, { all: true }, true);
    expect(view.divisions[0]?.leaderCount).toBe(1);
  });

  it("desativação automática é TUDO-OU-NADA: sem vagas suficientes ninguém é movido", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B", 2);
    for (let i = 0; i < 3; i++) seedPlayer(db, { divisionId: a });
    seedPlayer(db, { divisionId: b });
    const F = await authFor(db, founder);
    const prev = await div.deactivationPreview(d1(db), F, a);
    expect(prev.autoPossible).toBe(false);
    expect(prev.shortfall).toBe(2);
    await expect(div.deactivateDivision(d1(db), F, a, "AUTO")).rejects.toMatchObject({ code: "CAPACITY_EXCEEDED" });
    expect(count(db, "SELECT 1 FROM players WHERE division_id=?", a)).toBe(3);
    expect(one<{ active: number }>(db, "SELECT active FROM divisions WHERE id=?", a).active).toBe(1);
  });

  it("desativação automática com vagas: move todos, desativa e agenda reconciliação dos vinculados", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B", 10);
    const ps = [
      seedPlayer(db, { divisionId: a, discordUserId: "333333333333333333" }),
      seedPlayer(db, { divisionId: a }),
    ];
    const F = await authFor(db, founder);
    expect((await div.deactivateDivision(d1(db), F, a, "AUTO")).moved).toBe(2);
    expect(count(db, "SELECT 1 FROM players WHERE division_id=?", b)).toBe(2);
    expect(one<{ active: number }>(db, "SELECT active FROM divisions WHERE id=?", a).active).toBe(0);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='RECONCILE_MEMBER' AND player_id=?", ps[0])).toBe(1);
  });

  it("desativação manual: membros ficam ACTIVE sem divisão, mantêm situação e a equipe é avisada", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A");
    const p = seedPlayer(db, { divisionId: a });
    await div.deactivateDivision(d1(db), await authFor(db, founder), a, "MANUAL");
    const row = one<Record<string, unknown>>(db, "SELECT division_id, member_status FROM players WHERE id=?", p);
    expect(row["division_id"]).toBeNull();
    expect(row["member_status"]).toBe("ACTIVE");
    expect(count(db, "SELECT 1 FROM notifications WHERE type='APPROVED_WITHOUT_DIVISION'")).toBe(1);
  });

  it("15 entradas em 7 dias armam o aviso de liderança UMA vez; rearmar só conta entradas posteriores", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A", 100);
    const now = Date.now();
    for (let i = 0; i < 15; i++) {
      const p = seedPlayer(db, { divisionId: a });
      db.raw
        .prepare("INSERT INTO events (at,type,scope,player_id,player_visible,division_id) VALUES (?,?,?,?,1,?)")
        .run(now - i * 1000, "DIVISION_ALLOCATED", "MEMBER", p, a);
    }
    await div.checkLeadershipReview(d1(db), a);
    await div.checkLeadershipReview(d1(db), a);
    expect(count(db, "SELECT 1 FROM notifications WHERE type='DIVISION_LEADERSHIP_REVIEW_DUE'")).toBe(1);
    expect(
      one<{ leadership_review_state: string }>(db, "SELECT leadership_review_state FROM divisions")
        .leadership_review_state,
    ).toBe("DUE");
    await div.rearmLeadershipReview(d1(db), await authFor(db, founder), a);
    await div.checkLeadershipReview(d1(db), a);
    expect(
      one<{ leadership_review_state: string }>(db, "SELECT leadership_review_state FROM divisions")
        .leadership_review_state,
    ).toBe("IDLE");
  });

  it("transferência interna NÃO conta como entrada; retirar e re-alocar conta", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B");
    const p = seedPlayer(db, { divisionId: a });
    const F = await authFor(db, founder);
    await div.moveMembers(d1(db), F, { toDivisionId: b, playerIds: [p], preview: false });
    expect(count(db, "SELECT 1 FROM events WHERE type='DIVISION_ALLOCATED'")).toBe(0);
    await div.moveMembers(d1(db), F, { toDivisionId: null, playerIds: [p], preview: false });
    await div.moveMembers(d1(db), F, { toDivisionId: a, playerIds: [p], preview: false });
    expect(count(db, "SELECT 1 FROM events WHERE type='DIVISION_ALLOCATED' AND division_id=?", a)).toBe(1);
  });

  it("patch de divisão: capacidade exige permissão; nome/auto/ordem só o Fundador; desativar ocupada só o Fundador", async () => {
    const { db } = world();
    const a = seedDivision(db, "A");
    seedPlayer(db, { divisionId: a });
    const adm = seedPlayer(db, { role: "ADMIN" });
    const A = await authFor(db, adm);
    await expect(div.patchDivision(d1(db), A, a, { capacity: 40 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    override(db, adm, "manageDivisionCapacity", "ALLOW");
    override(db, adm, "manageDivisionActivation", "ALLOW");
    const A2 = await authFor(db, adm);
    expect((await div.patchDivision(d1(db), A2, a, { capacity: 40 })).capacity).toBe(40);
    await expect(div.patchDivision(d1(db), A2, a, { name: "X" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(div.patchDivision(d1(db), A2, a, { autoAllocationEnabled: false })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(div.patchDivision(d1(db), A2, a, { active: false })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("membros: situação, flags, administradores e banimento", () => {
  it("Subadmin só altera situação/flags na PRÓPRIA divisão e com o grant; nunca sobre Admin ou outra divisão", async () => {
    const { db } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B");
    const sub = seedPlayer(db, { divisionId: a });
    leader(db, a, sub, ["changeDivisionMemberStatus", "manageDivisionMemberFlags"]);
    const mine = seedPlayer(db, { divisionId: a }),
      other = seedPlayer(db, { divisionId: b }),
      adminInA = seedPlayer(db, { divisionId: a, role: "ADMIN" });
    const S = await authFor(db, sub);
    await mem.changeMemberStatus(d1(db), S, mine, "INACTIVE");
    await expect(mem.changeMemberStatus(d1(db), S, other, "INACTIVE")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(mem.changeMemberStatus(d1(db), S, adminInA, "INACTIVE")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await mem.setFlags(d1(db), S, mine, { inGameClan: true });
    await expect(mem.setFlags(d1(db), S, other, { inGameClan: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("situação INACTIVE mantém a vaga na divisão e agenda remoção dos cargos internos; BANIDO não é opção aqui", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A", 1);
    const p = seedPlayer(db, { divisionId: a, discordUserId: "444444444444444444" });
    await mem.changeMemberStatus(d1(db), await authFor(db, founder), p, "INACTIVE");
    expect(one<{ division_id: number }>(db, "SELECT division_id FROM players WHERE id=?", p).division_id).toBe(a); // ainda ocupa a vaga
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='RECONCILE_MEMBER' AND player_id=?", p)).toBe(1);
    await expect(mem.changeMemberStatus(d1(db), await authFor(db, founder), p, "BANNED" as never)).rejects.toBeTruthy();
  });

  it("Fundador é protegido: ninguém altera situação, flags de risco, cargo ou pede banimento dele", async () => {
    const { db, founder } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    for (const c of ["changeMemberStatus", "reviewBanRequests", "manageMemberFlags"]) override(db, adm, c, "ALLOW");
    const A = await authFor(db, adm);
    await expect(mem.changeMemberStatus(d1(db), A, founder, "INACTIVE")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(mem.requestBan(d1(db), A, founder, "motivo qualquer")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(mem.setAdminRole(d1(db), A, founder, false)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("flags: manuais, por plataforma, com evento; WhatsApp não vale para quem só escolheu Discord", async () => {
    const { db, founder } = world();
    const p = seedPlayer(db, { comm: "DISCORD" });
    const F = await authFor(db, founder);
    expect(await mem.setFlags(d1(db), F, p, { discordJoined: true, gameTagApplied: true })).toMatchObject({
      discordJoined: true,
      gameTagApplied: true,
      whatsappJoined: false,
    });
    await expect(mem.setFlags(d1(db), F, p, { whatsappJoined: true })).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
    expect(count(db, "SELECT 1 FROM events WHERE type='FLAGS_CHANGED' AND player_id=?", p)).toBe(1);
  });

  it("flags NÃO são preenchidas pelo cadastro nem pelo vínculo Discord (começam falsas)", () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: "555555555555555555" });
    expect(
      one<Record<string, number>>(
        db,
        "SELECT in_game_clan a, whatsapp_joined b, discord_joined c, game_tag_applied d FROM players WHERE id=?",
        p,
      ),
    ).toEqual({ a: 0, b: 0, c: 0, d: 0 });
  });

  it("promover a Administrador: só o Fundador, só membro ativo, e NADA é concedido", async () => {
    const { db, founder } = world();
    const p = seedPlayer(db),
      q = seedPlayer(db);
    const adm = seedPlayer(db, { role: "ADMIN" });
    grantDefault(db, "viewMembers", false);
    await expect(mem.setAdminRole(d1(db), await authFor(db, adm), p, true)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await mem.setAdminRole(d1(db), await authFor(db, founder), p, true);
    expect((await authFor(db, p)).adminPermissions).toEqual([]);
    db.raw.prepare("UPDATE players SET member_status='INACTIVE' WHERE id=?").run(q);
    await expect(mem.setAdminRole(d1(db), await authFor(db, founder), q, true)).rejects.toMatchObject({
      code: "STATE_CHANGED",
    });
  });

  it("pedido de banimento: Subadmin pede, não executa; um pedido pendente por pessoa; notifica quem revisa", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A");
    const sub = seedPlayer(db, { divisionId: a });
    leader(db, a, sub, ["requestMemberBan"]);
    const target = seedPlayer(db, { divisionId: a });
    const S = await authFor(db, sub);
    await mem.requestBan(d1(db), S, target, "quebrou regras do clã");
    expect(
      one<{ member_status: string }>(db, "SELECT member_status FROM players WHERE id=?", target).member_status,
    ).toBe("ACTIVE");
    await expect(mem.requestBan(d1(db), S, target, "de novo")).rejects.toMatchObject({ code: "STATE_CHANGED" });
    expect(count(db, "SELECT 1 FROM notification_recipients WHERE recipient_player_id=?", founder)).toBe(1);
    const other = seedPlayer(db, { divisionId: seedDivision(db, "B") });
    await expect(mem.requestBan(d1(db), S, other, "fora da divisão")).rejects.toMatchObject({ code: "FORBIDDEN" });
    const noGrant = seedPlayer(db);
    leader(db, seedDivision(db, "C"), noGrant, []);
    await expect(mem.requestBan(d1(db), await authFor(db, noGrant), target, "sem permissão")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("aprovar o banimento: bane do clã, libera vaga, tira líderes/permissões/sessões, cancela espera e agenda Discord", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A", 5);
    const sub = seedPlayer(db, { divisionId: a });
    leader(db, a, sub, ["requestMemberBan"]);
    const target = seedPlayer(db, { divisionId: a, discordUserId: "666666666666666666" });
    db.raw
      .prepare("INSERT INTO sessions (id_hash, player_id, created_at, last_seen_at) VALUES ('s1',?,?,?)")
      .run(target, T0, T0);
    const id = await mem.requestBan(d1(db), await authFor(db, sub), target, "motivo válido");
    const F = await authFor(db, founder);
    await mem.reviewBanRequest(d1(db), F, id, "APPROVE", "ok");
    expect(
      one<Record<string, unknown>>(db, "SELECT member_status, division_id FROM players WHERE id=?", target),
    ).toEqual({ member_status: "BANNED", division_id: null });
    expect(count(db, "SELECT 1 FROM sessions WHERE player_id=?", target)).toBe(0);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='RECONCILE_MEMBER' AND player_id=?", target)).toBe(1);
    expect(
      count(db, "SELECT 1 FROM notification_recipients WHERE resolved_at IS NULL AND recipient_player_id=?", founder),
    ).toBe(0);
    await expect(mem.reviewBanRequest(d1(db), F, id, "REJECT")).rejects.toMatchObject({ code: "STATE_CHANGED" });
  });

  it("rejeitar não muda a situação; Administrador não decide o próprio pedido; sem permissão não decide", async () => {
    const { db, founder } = world();
    const target = seedPlayer(db),
      adm = seedPlayer(db, { role: "ADMIN" }),
      other = seedPlayer(db, { role: "ADMIN" });
    override(db, adm, "reviewBanRequests", "ALLOW");
    const id = await mem.requestBan(d1(db), await authFor(db, adm), target, "motivo válido");
    await expect(mem.reviewBanRequest(d1(db), await authFor(db, adm), id, "APPROVE")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(mem.reviewBanRequest(d1(db), await authFor(db, other), id, "APPROVE")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await mem.reviewBanRequest(d1(db), await authFor(db, founder), id, "REJECT");
    expect(
      one<{ member_status: string }>(db, "SELECT member_status FROM players WHERE id=?", target).member_status,
    ).toBe("ACTIVE");
  });

  it("listagem de membros respeita o escopo: Subadmin só vê a própria divisão; sem escopo => 403", async () => {
    const { db } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B");
    const sub = seedPlayer(db, { divisionId: a });
    leader(db, a, sub, ["viewDivisionMembers"]);
    seedPlayer(db, { divisionId: a });
    seedPlayer(db, { divisionId: b });
    const S = await authFor(db, sub);
    const { scopeFor } = await import("../lib/permissions");
    const scope = scopeFor(
      { isFounder: false, adminPermissions: S.adminPermissions, subadmin: S.subadmin },
      "viewMembers",
      "viewDivisionMembers",
    );
    const page = await mem.listMembers(d1(db), scope, { limit: 50 });
    expect(page.items.every((m) => m.division?.id === a)).toBe(true);
    expect(page.items.length).toBe(2);
    await expect(mem.listMembers(d1(db), { all: false, divisionIds: [] }, { limit: 10 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("permissões do Fundador", () => {
  it("só o Fundador altera padrões, exceções e grants; registra eventos; ninguém altera as próprias", async () => {
    const { db, founder } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    const F = await authFor(db, founder),
      A = await authFor(db, adm);
    await expect(perm.setDefault(d1(db), A, "viewMembers", true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(perm.setOverride(d1(db), A, adm, "viewMembers", "ALLOW")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await perm.setDefault(d1(db), F, "viewMembers", true);
    await perm.setOverride(d1(db), F, adm, "viewMembers", "DENY");
    expect((await authFor(db, adm)).adminPermissions).toEqual([]);
    await perm.setOverride(d1(db), F, adm, "viewMembers", "INHERIT");
    expect((await authFor(db, adm)).adminPermissions).toEqual(["viewMembers"]);
    expect(
      count(
        db,
        "SELECT 1 FROM events WHERE type IN ('PERMISSION_GRANTED','PERMISSION_REVOKED','PERMISSION_DEFAULT_CHANGED')",
      ),
    ).toBe(3);
    const ov = await perm.overview(d1(db), F);
    expect(ov.defaults.find((d) => d.code === "viewMembers")?.defaultEnabled).toBe(true);
  });
  it("exceção só para Administrador (jogador comum e Fundador são recusados)", async () => {
    const { db, founder } = world();
    const p = seedPlayer(db);
    const F = await authFor(db, founder);
    await expect(perm.setOverride(d1(db), F, p, "viewMembers", "ALLOW")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(perm.setOverride(d1(db), F, founder, "viewMembers", "ALLOW")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it("grant de Subadmin por designação; permissão fora do catálogo é recusada", async () => {
    const { db, founder } = world();
    const a = seedDivision(db, "A");
    const p = seedPlayer(db);
    const id = leader(db, a, p);
    const F = await authFor(db, founder);
    await perm.setSubadminPermission(d1(db), F, id, "requestMemberBan", true);
    expect((await authFor(db, p)).subadmin[0]?.permissions).toEqual(["requestMemberBan"]);
    await expect(perm.setSubadminPermission(d1(db), F, id, "viewMembers" as never, true)).rejects.toBeTruthy();
    void all;
  });
});
