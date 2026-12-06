import { describe, expect, it } from "vitest";
import {
  Client,
  login,
  makeDivision,
  makeFounder,
  one,
  openRecruitment,
  register,
  rows,
  setSlotLinks,
  setupFounder,
  slotId,
  sql,
} from "./helpers";

describe("fluxo: cadastro → aprovação → fila → vaga → resultado → membro → integração", () => {
  it("cenários 1–2: cria conta só com UID e senha, valida e impede UID repetido", async () => {
    await openRecruitment();
    const { client, code } = await register("10000003");
    expect(code).toBe("7DS-C0001");
    const me = await client.get("/api/me");
    expect(me.status).toBe(200);
    expect(me.json).toMatchObject({
      code: "7DS-C0001",
      uid: "10000003",
      applicationStatus: "PENDING",
      memberStatus: "NOT_MEMBER",
      integrationStatus: "NOT_APPLICABLE",
      evaluation: null,
      integrationLinks: null,
      role: "PLAYER",
      permissions: [],
    });
    expect(JSON.stringify(me.json)).not.toMatch(/email|hash|salt|password/i);

    const dup = new Client();
    const r = await dup.post("/api/applications", {
      name: "Nome",
      age: 20,
      gamePlatform: "PC",
      commPlatform: "WHATSAPP",
      nick: "outro",
      uid: "10000003",
      key: "A".repeat(43),
      whatsappName: "Zap",
      whatsappNumber: "11912345678",
      website: "",
    });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("UID_TAKEN");
    expect((await rows("SELECT id FROM players WHERE uid = '10000003'")).length).toBe(1);

    const young = await new Client().post("/api/applications", {
      name: "Nome",
      age: 15,
      gamePlatform: "PC",
      commPlatform: "WHATSAPP",
      nick: "novo1",
      uid: "10000009",
      key: "A".repeat(43),
      whatsappName: "Zap",
      whatsappNumber: "11912345678",
      website: "",
    });
    expect(young.status).toBe(400);
    expect(young.json.error.fields.age).toBeTruthy();

    // Login só com UID e chave derivada; logout encerra a sessão.
    const again = await login("10000003");
    expect((await again.get("/api/me")).status).toBe(200);
    expect((await again.post("/api/auth/logout")).status).toBe(200);
    expect((await again.get("/api/me")).status).toBe(401);
  });

  it("cadastro com Ambos exige os dois contatos", async () => {
    await openRecruitment();
    const res = await new Client().post("/api/applications", {
      name: "Nome",
      age: 20,
      gamePlatform: "PC",
      commPlatform: "BOTH",
      nick: "ambos1",
      uid: "10000004",
      key: "A".repeat(43),
      whatsappName: "Zap",
      whatsappNumber: "11912345678",
      website: "",
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.json.error.fields)).toEqual(expect.arrayContaining(["discordDisplay", "discordUsername"]));
  });

  it("recrutamento fechado recusa o cadastro", async () => {
    const res = await register("10000007").catch((e) => e);
    expect(String(res.message)).toContain("403");
  });

  it("fluxo completo do WhatsApp até a integração", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    await setSlotLinks([["WHATSAPP", 1]]);
    // v2: virar membro exige divisão. Com distribuição automática ligada e uma divisão elegível, a alocação é imediata.
    await makeDivision("Alfa");
    await sql("UPDATE settings SET auto_allocation_enabled = 1 WHERE id = 1");

    // Cenário 3: pendente, sem convite.
    expect((await p.client.get("/api/me")).json.evaluation).toBeNull();

    // Aprova: entra na fila e, com vaga disponível, é encaminhado na hora.
    expect(
      (await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "APPROVE", note: "ok" })).status,
    ).toBe(200);
    let me = (await p.client.get("/api/me")).json;
    expect(me.applicationStatus).toBe("APPROVED");
    expect(me.evaluation).toMatchObject({
      state: "ASSIGNED",
      platform: "WHATSAPP",
      slot: { name: "Grupo de Avaliação 1", inviteUrl: "https://chat.whatsapp.com/teste1" },
    });
    expect(me.memberStatus).toBe("NOT_MEMBER");

    // Resultado aprovado: vira membro, integração pendente, vaga aguardando liberação.
    const attemptId = me.evaluation.attemptId;
    expect((await f.client.post(`/api/staff/attempts/${attemptId}/result`, { result: "APPROVED" })).status).toBe(200);
    me = (await p.client.get("/api/me")).json;
    expect(me).toMatchObject({
      memberStatus: "ACTIVE",
      integrationStatus: "PENDING",
      evaluation: { state: "APPROVED", slot: null },
    });
    expect(me.integrationLinks).toEqual({
      discord: null,
      whatsapp: "https://chat.whatsapp.com/IwGVMwis7TO42GHUQnNp3x",
    });
    expect((await one("SELECT state FROM slots WHERE kind='WHATSAPP' AND position=1")).state).toBe("WAITING_RELEASE");

    // O Administrador (com a permissão) libera a vaga e confirma a integração.
    expect((await f.client.post(`/api/manage/slots/${await slotId("WHATSAPP", 1)}/release`)).status).toBe(200);
    expect((await f.client.post(`/api/manage/players/${p.id}/integration`)).status).toBe(200);
    me = (await p.client.get("/api/me")).json;
    expect(me.integrationStatus).toBe("CONFIRMED");

    // Linha do tempo do jogador: sem notas nem eventos internos.
    const ev = (await p.client.get("/api/me/events")).json;
    const types = ev.items.map((i: any) => i.type);
    expect(types).toEqual(
      expect.arrayContaining([
        "APPLICATION_RECEIVED",
        "APPLICATION_APPROVED",
        "QUEUED",
        "SLOT_ASSIGNED",
        "RESULT_APPROVED",
        "MEMBER_CREATED",
        "INTEGRATION_CONFIRMED",
      ]),
    );
    expect(types).not.toContain("SLOT_WAITING_RELEASE");
    expect(JSON.stringify(ev)).not.toContain('"note"');
  });

  it("cenário 7–8: Ambos escolhe plataforma; fila por ordem de espera e vaga só reutilizada após liberação", async () => {
    const f = await setupFounder();
    await setSlotLinks([["DISCORD", 1]]);
    const a = await register("10000004", { comm: "BOTH" });
    const b = await register("10000005", { comm: "DISCORD" });
    await f.client.post(`/api/staff/players/${a.id}/application`, { decision: "APPROVE" });
    await f.client.post(`/api/staff/players/${b.id}/application`, { decision: "APPROVE" });

    let ma = (await a.client.get("/api/me")).json;
    expect(ma.evaluation.state).toBe("CHOOSE_PLATFORM");
    expect(ma.evaluation.platform).toBeNull();
    // 10000005 (só Discord) já foi encaminhado à única vaga com link, na hora da aprovação.
    let mb = (await b.client.get("/api/me")).json;
    expect(mb.evaluation).toMatchObject({
      state: "ASSIGNED",
      platform: "DISCORD",
      slot: { name: "Avaliação Discord 1" },
    });

    // Quem marcou Ambos escolhe o Discord e espera na fila (não há vaga livre).
    expect((await a.client.post("/api/me/evaluation/platform", { platform: "DISCORD" })).status).toBe(200);
    ma = (await a.client.get("/api/me")).json;
    expect(ma.evaluation).toMatchObject({ state: "QUEUED", queuePosition: 1, slot: null });

    // "Já entrei" só no Discord e só em ASSIGNED.
    expect((await b.client.post("/api/me/evaluation/joined")).status).toBe(200);
    expect((await a.client.post("/api/me/evaluation/joined")).status).toBe(409);

    // Ausente: a vaga fica aguardando liberação e a fila não avança até um Administrador confirmar.
    await f.client.post(`/api/staff/attempts/${mb.evaluation.attemptId}/result`, { result: "ABSENT" });
    ma = (await a.client.get("/api/me")).json;
    expect(ma.evaluation.state).toBe("QUEUED");
    const sid = await slotId("DISCORD", 1);
    expect((await f.client.post(`/api/manage/slots/${sid}/release`)).status).toBe(200);
    ma = (await a.client.get("/api/me")).json;
    expect(ma.evaluation).toMatchObject({ state: "ASSIGNED" });

    // Nova tentativa só com autorização; a anterior continua no histórico.
    mb = (await b.client.get("/api/me")).json;
    expect(mb.evaluation.state).toBe("ABSENT");
    expect((await f.client.post(`/api/staff/players/${b.id}/attempts`)).status).toBe(200);
    mb = (await b.client.get("/api/me")).json;
    expect(mb.evaluation).toMatchObject({ number: 2, state: "QUEUED" });
    const detail = (await f.client.get(`/api/staff/players/${b.id}`)).json;
    expect(detail.attempts.map((x: any) => [x.number, x.state])).toEqual([
      [2, "QUEUED"],
      [1, "ABSENT"],
    ]);
  });

  it("cenário 4–5: reprovar com nota (candidato não vê o motivo) e reabrir", async () => {
    const f = await setupFounder();
    const p = await register("10000005", { comm: "DISCORD" });
    expect(
      (await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "REJECT", note: "motivo interno" }))
        .status,
    ).toBe(200);
    const me = (await p.client.get("/api/me")).json;
    expect(me.applicationStatus).toBe("REJECTED");
    const ev = (await p.client.get("/api/me/events")).json;
    expect(JSON.stringify(ev)).not.toContain("motivo interno");
    // Repetir a decisão cai na guarda.
    const again = await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "REJECT" });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe("STATE_CHANGED");
    expect((await f.client.post(`/api/staff/players/${p.id}/application`, { decision: "REOPEN" })).status).toBe(200);
    expect((await p.client.get("/api/me")).json.applicationStatus).toBe("PENDING");
    const detail = (await f.client.get(`/api/staff/players/${p.id}`)).json;
    expect(detail.events.map((e: any) => e.type)).toEqual([
      "APPLICATION_REOPENED",
      "APPLICATION_REJECTED",
      "APPLICATION_RECEIVED",
    ]);
    expect(detail.events.find((e: any) => e.type === "APPLICATION_REJECTED").note).toBe("motivo interno");
  });

  it("cenário 6: pausar e retomar não mexe em processos recebidos", async () => {
    const f = await setupFounder();
    const p = await register("10000003");
    expect((await f.client.put("/api/staff/recruitment", { open: false })).json).toEqual({ recruitmentOpen: false });
    expect((await new Client().get("/api/public/status")).json.recruitmentOpen).toBe(false);
    expect((await p.client.get("/api/me")).status).toBe(200);
    const closed = await new Client("203.0.113.99").post("/api/applications", {
      name: "Nome",
      age: 20,
      gamePlatform: "PC",
      commPlatform: "WHATSAPP",
      nick: "novo2",
      uid: "10000010",
      key: "A".repeat(43),
      whatsappName: "Zap",
      whatsappNumber: "11912345678",
      website: "",
    });
    expect(closed.status).toBe(403);
    expect(closed.json.error.code).toBe("RECRUITMENT_CLOSED");
    await f.client.put("/api/staff/recruitment", { open: true });
    expect((await new Client().get("/api/public/status")).json.recruitmentOpen).toBe(true);
    void sql;
    void makeFounder;
  });
});
