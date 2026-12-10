import { describe, expect, it } from "vitest";
import {
  completeJob,
  desiredFor,
  enqueueDivisionCreate,
  enqueueDivisionDelete,
  enqueueMessage,
  enqueueReconcile,
  listDivisionStructures,
  failJob,
  leaseJobs,
  retryJobs,
} from "../modules/discord/outbox";
import { completeLink, createLinkCode, hashLinkCode, unlinkAsFounder, unlinkOwn } from "../modules/discord/link";
import { discordStatus } from "../modules/discord/status";
import { runBatch } from "../db/raw";
import { hashKey } from "../lib/crypto";
import { authFor, count, d1, env, one, seedDivision, seedPlayer, T0, world, all } from "./helpers";

const SNOW = "123456789012345678";

describe("fila Discord: lease, dedupe e falhas", () => {
  it("reconciliação só existe para conta vinculada e é deduplicada enquanto pendente", async () => {
    const { db } = world();
    const unlinked = seedPlayer(db),
      linked = seedPlayer(db, { discordUserId: SNOW });
    await runBatch(d1(db), enqueueReconcile(unlinked, T0));
    expect(count(db, "SELECT 1 FROM discord_outbox")).toBe(0);
    await runBatch(d1(db), enqueueReconcile(linked, T0));
    await runBatch(d1(db), enqueueReconcile(linked, T0 + 1));
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE status='PENDING'")).toBe(1);
    expect(
      one<{ discord_sync_status: string }>(db, "SELECT discord_sync_status FROM players WHERE id=?", linked)
        .discord_sync_status,
    ).toBe("PENDING");
  });

  it("mudança DURANTE o processamento cria uma tarefa seguinte (não se perde)", async () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    await runBatch(d1(db), enqueueReconcile(p, T0));
    const [job] = await leaseJobs(d1(db), "bot-1");
    expect(job?.kind).toBe("RECONCILE_MEMBER");
    await runBatch(d1(db), enqueueReconcile(p, Date.now()));
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE status='PENDING'")).toBe(1);
  });

  it("lease entrega cada tarefa a um único consumidor; token errado não conclui", async () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    await runBatch(d1(db), enqueueReconcile(p, T0));
    const first = await leaseJobs(d1(db), "bot-1");
    const second = await leaseJobs(d1(db), "bot-2");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
    await expect(completeJob(d1(db), first[0]!.id, "token-errado-123")).rejects.toMatchObject({
      code: "STATE_CHANGED",
    });
    await completeJob(d1(db), first[0]!.id, first[0]!.leaseToken);
    expect(one<{ status: string }>(db, "SELECT status FROM discord_outbox").status).toBe("SENT");
    expect(
      one<{ discord_sync_status: string }>(db, "SELECT discord_sync_status FROM players WHERE id=?", p)
        .discord_sync_status,
    ).toBe("SYNCED");
    await expect(completeJob(d1(db), first[0]!.id, first[0]!.leaseToken)).rejects.toMatchObject({
      code: "STATE_CHANGED",
    }); // idempotente: não conclui duas vezes
  });

  it("lease vencido volta a ser entregue (bot caiu no meio)", async () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    await runBatch(d1(db), enqueueReconcile(p, T0));
    const [a] = await leaseJobs(d1(db), "bot-1");
    db.raw.prepare("UPDATE discord_outbox SET locked_until = ?").run(Date.now() - 1000);
    const [b] = await leaseJobs(d1(db), "bot-2");
    expect(b?.id).toBe(a?.id);
    expect(b?.leaseToken).not.toBe(a?.leaseToken);
    await expect(completeJob(d1(db), a!.id, a!.leaseToken)).rejects.toMatchObject({ code: "STATE_CHANGED" }); // o antigo consumidor perdeu o lease
  });

  it("falha temporária: volta com espera crescente; permanente: DEAD + aviso à equipe + evento", async () => {
    const { db, founder } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    await runBatch(d1(db), enqueueReconcile(p, T0));
    const [a] = await leaseJobs(d1(db), "bot");
    expect(await failJob(d1(db), a!.id, a!.leaseToken, "RATE_LIMITED")).toBe("RETRY");
    const row = one<Record<string, number | string>>(db, "SELECT status, next_try_at, tries FROM discord_outbox");
    expect(row["status"]).toBe("PENDING");
    expect(Number(row["next_try_at"])).toBeGreaterThan(Date.now());
    expect(await leaseJobs(d1(db), "bot")).toHaveLength(0); // ainda dentro da espera
    db.raw.prepare("UPDATE discord_outbox SET next_try_at = 0").run();
    const [b] = await leaseJobs(d1(db), "bot");
    expect(await failJob(d1(db), b!.id, b!.leaseToken, "ROLE_HIERARCHY")).toBe("DEAD");
    expect(one<{ status: string }>(db, "SELECT status FROM discord_outbox").status).toBe("DEAD");
    expect(
      one<{ discord_sync_status: string }>(db, "SELECT discord_sync_status FROM players WHERE id=?", p)
        .discord_sync_status,
    ).toBe("FAILED");
    expect(count(db, "SELECT 1 FROM notifications WHERE type='DISCORD_JOB_FAILED'")).toBe(1);
    expect(count(db, "SELECT 1 FROM notification_recipients WHERE recipient_player_id=?", founder)).toBe(1);
    expect(count(db, "SELECT 1 FROM events WHERE type='DISCORD_JOB_DEAD'")).toBe(1);
    // nova tentativa manual
    expect(await retryJobs(d1(db))).toBe(1);
    expect(one<{ status: string }>(db, "SELECT status FROM discord_outbox").status).toBe("PENDING");
  });

  it("limite de tentativas: erro temporário repetido vira DEAD", async () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    await runBatch(d1(db), enqueueReconcile(p, T0));
    let outcome = "RETRY";
    for (let i = 0; i < 12 && outcome === "RETRY"; i++) {
      db.raw.prepare("UPDATE discord_outbox SET next_try_at = 0 WHERE status='PENDING'").run();
      const [j] = await leaseJobs(d1(db), "bot");
      outcome = await failJob(d1(db), j!.id, j!.leaseToken, "NETWORK");
    }
    expect(outcome).toBe("DEAD");
  });

  it("mensagens: atraso mínimo de 10 s, serialização por destinatário e sem texto/contato no payload", async () => {
    const { db } = world();
    const now = Date.now();
    await runBatch(d1(db), [
      enqueueMessage({
        kind: "SEND_MESSAGE",
        template: "CLAN_WELCOME",
        discordUserId: SNOW,
        divisionId: null,
        at: now,
        delayMs: 10_000,
      }),
      enqueueMessage({
        kind: "SEND_MESSAGE",
        template: "DIVISION_WELCOME",
        discordUserId: SNOW,
        divisionId: 3,
        at: now,
        delayMs: 10_000,
      }),
    ]);
    expect(await leaseJobs(d1(db), "bot")).toHaveLength(0); // ainda não passou o atraso
    db.raw.prepare("UPDATE discord_outbox SET not_before_at = 0").run();
    const first = await leaseJobs(d1(db), "bot");
    expect(first).toHaveLength(1); // a segunda mensagem do MESMO usuário espera a primeira
    expect(
      JSON.parse(
        String(one<{ payload: string }>(db, "SELECT payload FROM discord_outbox ORDER BY id LIMIT 1").payload),
      ),
    ).toEqual({ template: "CLAN_WELCOME", discordUserId: SNOW });
    await completeJob(d1(db), first[0]!.id, first[0]!.leaseToken);
    const next = await leaseJobs(d1(db), "bot");
    expect(next[0]?.payload["template"]).toBe("DIVISION_WELCOME"); // clã primeiro, depois divisão
  });

  it("mensagem duplicada (mesmo evento reenviado) não duplica a tarefa", async () => {
    const { db } = world();
    const at = Date.now();
    const m = () =>
      enqueueMessage({
        kind: "SEND_MESSAGE",
        template: "SERVER_WELCOME",
        discordUserId: SNOW,
        divisionId: null,
        at,
        delayMs: 10_000,
      });
    await runBatch(d1(db), [m()]);
    await runBatch(d1(db), [m()]);
    expect(count(db, "SELECT 1 FROM discord_outbox")).toBe(1);
  });

  it("tipo de mensagem desligado pelo Fundador é encerrado sem enviar", async () => {
    const { db } = world();
    await runBatch(d1(db), [
      enqueueMessage({
        kind: "SEND_MESSAGE",
        template: "CLAN_WELCOME",
        discordUserId: SNOW,
        divisionId: null,
        at: T0,
        delayMs: 0,
      }),
    ]);
    db.raw.prepare("UPDATE settings SET msg_clan_welcome_enabled = 0").run();
    expect(await leaseJobs(d1(db), "bot")).toHaveLength(0);
    expect(one<{ last_error_code: string }>(db, "SELECT last_error_code FROM discord_outbox").last_error_code).toBe(
      "DISABLED",
    );
  });

  it("sincronização desligada: reconciliação não é criada nem entregue", async () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    db.raw.prepare("UPDATE settings SET discord_sync_enabled = 0").run();
    await runBatch(d1(db), enqueueReconcile(p, T0));
    expect(count(db, "SELECT 1 FROM discord_outbox")).toBe(0);
  });

  it("dados do envio são lidos na hora: cargos desejados refletem o estado ATUAL, sem guardar contato no payload", async () => {
    const { db } = world();
    const d = seedDivision(db, "A");
    const p = seedPlayer(db, { discordUserId: SNOW, divisionId: d });
    await runBatch(d1(db), enqueueReconcile(p, T0));
    db.raw.prepare("UPDATE players SET member_status='INACTIVE' WHERE id=?").run(p); // mudou depois de enfileirar
    const [j] = await leaseJobs(d1(db), "bot");
    expect(j?.data["desired"]).toEqual(["COMMUNITY"]);
    expect(j?.data["discordUserId"]).toBe(SNOW);
    expect(String(one<{ payload: string }>(db, "SELECT payload FROM discord_outbox").payload)).toBe("{}");
    expect((await desiredFor(d1(db), p)).desired).toEqual(["COMMUNITY"]);
  });

  it("aviso de cadastro: dados lidos na hora do envio e payload sem dado pessoal", async () => {
    const { db } = world();
    const p = seedPlayer(db, { member: "NOT_MEMBER", nick: "Novato" });
    db.raw
      .prepare(
        "INSERT INTO discord_outbox (kind, player_id, payload, dedupe_key, next_try_at, not_before_at, created_at, updated_at) VALUES ('REGISTRATION_NOTICE',?, '{}', 'reg:x', 0,0,0,0)",
      )
      .run(p);
    const [j] = await leaseJobs(d1(db), "bot");
    expect(j?.data["nick"]).toBe("Novato");
    expect(JSON.stringify(j?.data)).not.toContain("whatsapp");
  });

  it("status da integração: bot online só com batimento recente; sem tokens ou IDs", async () => {
    const { db } = world();
    expect((await discordStatus(d1(db))).botOnline).toBe(false);
    db.raw.prepare("UPDATE bot_heartbeat SET last_seen_at = ?, state='READY', version='1.0.0'").run(Date.now());
    const s = await discordStatus(d1(db));
    expect(s.botOnline).toBe(true);
    expect(JSON.stringify(s)).not.toMatch(/token|discord_user_id|[0-9]{17,20}/i);
    db.raw.prepare("UPDATE bot_heartbeat SET last_seen_at = ?").run(Date.now() - 5 * 60_000);
    expect((await discordStatus(d1(db))).botOnline).toBe(false);
  });
});

describe("vínculo por código", () => {
  it("fluxo completo: código nasce no site, vale 10 min, uso único, vincula e agenda reconciliação", async () => {
    const { db } = world();
    const p = seedPlayer(db);
    const e = env(db);
    const { code, expiresAt } = await createLinkCode(e, await authFor(db, p));
    expect(code).toHaveLength(8);
    expect(Date.parse(expiresAt) - Date.now()).toBeLessThan(10 * 60_000 + 2000);
    expect(String(one<{ code_hash: string }>(db, "SELECT code_hash FROM discord_link_codes").code_hash)).not.toContain(
      code,
    ); // só o hash
    const r = await completeLink(e, code, SNOW);
    expect(r.code).toMatch(/^7DS-C/);
    expect(
      one<{ discord_user_id: string }>(db, "SELECT discord_user_id FROM players WHERE id=?", p).discord_user_id,
    ).toBe(SNOW);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind='RECONCILE_MEMBER'")).toBe(1);
    expect(count(db, "SELECT 1 FROM events WHERE type='DISCORD_LINKED'")).toBe(1);
    await expect(completeLink(e, code, "999999999999999999")).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); // uso único
  });

  it("código errado, vencido ou invalidado por um novo é recusado", async () => {
    const { db } = world();
    const p = seedPlayer(db),
      e = env(db),
      A = await authFor(db, p);
    await expect(completeLink(e, "AAAAAAAA", SNOW)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const c1 = (await createLinkCode(e, A)).code;
    const c2 = (await createLinkCode(e, A)).code;
    await expect(completeLink(e, c1, SNOW)).rejects.toMatchObject({ code: "VALIDATION_FAILED" }); // o primeiro foi invalidado
    db.raw
      .prepare("UPDATE discord_link_codes SET expires_at = ? WHERE used_at IS NULL AND invalidated_at IS NULL")
      .run(Date.now() - 1);
    await expect(completeLink(e, c2, SNOW)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await hashLinkCode(e.PEPPER, c1)).not.toBe(await hashLinkCode(e.PEPPER, c2));
  });

  it("um Discord só vincula UMA conta; conta já vinculada não gera novo código", async () => {
    const { db } = world();
    const a = seedPlayer(db),
      b = seedPlayer(db),
      e = env(db);
    await completeLink(e, (await createLinkCode(e, await authFor(db, a))).code, SNOW);
    await expect(completeLink(e, (await createLinkCode(e, await authFor(db, b))).code, SNOW)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(
      one<{ discord_user_id: string | null }>(db, "SELECT discord_user_id FROM players WHERE id=?", b).discord_user_id,
    ).toBeNull();
    await expect(createLinkCode(e, await authFor(db, a))).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("conta banida não vincula", async () => {
    const { db } = world();
    const p = seedPlayer(db, { member: "BANNED" });
    await expect(createLinkCode(env(db), await authFor(db, p))).rejects.toMatchObject({ code: "ACCOUNT_BLOCKED" });
  });

  it("limites: no máx. 5 códigos por hora por conta; 10 tentativas erradas por hora por Discord", async () => {
    const { db } = world();
    const p = seedPlayer(db),
      e = env(db),
      A = await authFor(db, p);
    for (let i = 0; i < 5; i++) await createLinkCode(e, A);
    await expect(createLinkCode(e, A)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    for (let i = 0; i < 10; i++)
      await expect(completeLink(e, "BBBBBBBB", "777777777777777777")).rejects.toMatchObject({
        code: "VALIDATION_FAILED",
      });
    await expect(completeLink(e, "BBBBBBBB", "777777777777777777")).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("desvincular exige a senha; os cargos saem ANTES de o vínculo cair (UNLINK_PENDING -> bot -> NOT_LINKED)", async () => {
    const { db } = world();
    const p = seedPlayer(db, { discordUserId: SNOW });
    const e = env(db);
    db.raw
      .prepare("UPDATE players SET auth_salt='salt', auth_hash=? WHERE id=?")
      .run(await hashKey(e.PEPPER, "salt", "chave-correta"), p);
    const A = await authFor(db, p);
    await expect(unlinkOwn(e, A, "chave-errada")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await unlinkOwn(e, A, "chave-correta");
    expect(
      one<{ discord_sync_status: string; discord_user_id: string | null }>(
        db,
        "SELECT discord_sync_status, discord_user_id FROM players WHERE id=?",
        p,
      ),
    ).toEqual({ discord_sync_status: "UNLINK_PENDING", discord_user_id: SNOW });
    const [j] = await leaseJobs(d1(db), "bot");
    expect(j?.data["desired"]).toEqual([]);
    expect(j?.data["unlink"]).toBe(true);
    await completeJob(d1(db), j!.id, j!.leaseToken);
    expect(
      one<{ discord_sync_status: string; discord_user_id: string | null }>(
        db,
        "SELECT discord_sync_status, discord_user_id FROM players WHERE id=?",
        p,
      ),
    ).toEqual({ discord_sync_status: "NOT_LINKED", discord_user_id: null });
    expect(count(db, "SELECT 1 FROM events WHERE type='DISCORD_UNLINKED'")).toBe(1);
  });

  it("só o Fundador desvincula outra conta", async () => {
    const { db, founder } = world();
    const p = seedPlayer(db, { discordUserId: SNOW }),
      q = seedPlayer(db);
    await expect(unlinkAsFounder(d1(db), await authFor(db, q), p)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await unlinkAsFounder(d1(db), await authFor(db, founder), p);
    expect(
      one<{ discord_sync_status: string }>(db, "SELECT discord_sync_status FROM players WHERE id=?", p)
        .discord_sync_status,
    ).toBe("UNLINK_PENDING");
    void all;
  });
});

describe("estrutura de divisão no Discord (criada e apagada pelo bot)", () => {
  const RES = {
    categoryId: "700000000000000001",
    chatChannelId: "700000000000000002",
    voiceChannelId: "700000000000000003",
    memberRoleId: "700000000000000004",
    subadminRoleId: "700000000000000005",
  };

  it("criar: tarefa única por divisão; o bot devolve os IDs e o site os guarda", async () => {
    const { db } = world();
    const div = seedDivision(db, "Alfa");
    await runBatch(d1(db), [enqueueDivisionCreate(div, "Alfa", T0)]);
    await runBatch(d1(db), [enqueueDivisionCreate(div, "Alfa", T0 + 1)]);
    expect(count(db, "SELECT 1 FROM discord_outbox WHERE kind = 'DIVISION_CREATE'")).toBe(1);
    const [job] = await leaseJobs(d1(db), "bot");
    expect(job).toMatchObject({ kind: "DIVISION_CREATE", payload: { divisionId: div, name: "Alfa" } });
    await completeJob(d1(db), job!.id, job!.leaseToken, RES);
    expect(await listDivisionStructures(d1(db))).toEqual([{ divisionId: div, ...RES }]);
  });

  it("apagar: o payload leva os IDs gravados e, concluída a tarefa, a linha some; sem estrutura criada, nada é enfileirado", async () => {
    const { db } = world();
    const div = seedDivision(db, "Beta");
    await runBatch(d1(db), [enqueueDivisionDelete(div, T0)]);
    expect(count(db, "SELECT 1 FROM discord_outbox")).toBe(0); // a divisão nunca teve estrutura criada pelo bot
    db.raw
      .prepare(
        "INSERT INTO discord_divisions (division_id, category_id, chat_channel_id, voice_channel_id, member_role_id, subadmin_role_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(div, RES.categoryId, RES.chatChannelId, RES.voiceChannelId, RES.memberRoleId, RES.subadminRoleId, T0);
    await runBatch(d1(db), [enqueueDivisionDelete(div, T0)]);
    const [job] = await leaseJobs(d1(db), "bot");
    expect(job).toMatchObject({ kind: "DIVISION_DELETE", payload: { divisionId: div, ...RES } });
    await completeJob(d1(db), job!.id, job!.leaseToken);
    expect(count(db, "SELECT 1 FROM discord_divisions")).toBe(0);
  });

  it("automação do Discord desligada: nada é criado nem apagado", async () => {
    const { db } = world();
    const div = seedDivision(db, "Gama");
    db.raw.prepare("UPDATE settings SET discord_sync_enabled = 0").run();
    await runBatch(d1(db), [enqueueDivisionCreate(div, "Gama", T0)]);
    expect(count(db, "SELECT 1 FROM discord_outbox")).toBe(0);
  });

  it("a 2ª mensagem do clã também respeita o interruptor da mensagem do clã", async () => {
    const { db } = world();
    await runBatch(d1(db), [
      enqueueMessage({
        kind: "SEND_MESSAGE",
        template: "CLAN_WELCOME_2",
        discordUserId: SNOW,
        divisionId: null,
        at: T0,
        delayMs: 0,
      }),
    ]);
    db.raw.prepare("UPDATE settings SET msg_clan_welcome_enabled = 0").run();
    expect(await leaseJobs(d1(db), "bot")).toHaveLength(0);
  });
});
