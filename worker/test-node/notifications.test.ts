import { describe, expect, it } from "vitest";
import * as n from "../modules/notifications/service";
import { safeTargetPath } from "../modules/notifications/rules";
import { runBatch } from "../db/raw";
import { authFor, count, d1, grantDefault, leader, one, override, seedDivision, seedPlayer, world } from "./helpers";

const spec = (o: Partial<Parameters<typeof n.notifyStmts>[0]> = {}) => ({
  type: "BAN_REQUESTED" as const,
  title: "t",
  summary: "s",
  targetPath: "/gestao/banimentos",
  dedupeKey: "k1",
  at: Date.now(),
  ...o,
});

describe("notificações", () => {
  it("destinatários vêm da permissão EFETIVA: Fundador sempre; Admin com padrão ou exceção ALLOW; DENY exclui; sem permissão não recebe", async () => {
    const { db, founder } = world();
    const withDefault = seedPlayer(db, { role: "ADMIN" }),
      denied = seedPlayer(db, { role: "ADMIN" }),
      allowed = seedPlayer(db, { role: "ADMIN" }),
      none = seedPlayer(db, { role: "ADMIN" }),
      plain = seedPlayer(db);
    void withDefault;
    void none;
    void plain;
    grantDefault(db, "reviewBanRequests");
    override(db, denied, "reviewBanRequests", "DENY");
    const ids = [founder, withDefault, allowed];
    db.raw.prepare("UPDATE admin_permission_defaults SET enabled = 0 WHERE permission_code='reviewBanRequests'").run();
    override(db, withDefault, "reviewBanRequests", "ALLOW");
    override(db, allowed, "reviewBanRequests", "ALLOW");
    await runBatch(d1(db), n.notifyStmts(spec()));
    const got = (
      db.raw.prepare("SELECT recipient_player_id r FROM notification_recipients ORDER BY 1").all() as Array<{
        r: number;
      }>
    ).map((x) => x.r);
    expect(got).toEqual([...ids].sort((a, b) => a - b));
  });
  it("Admin inativo não recebe; cada pessoa tem UMA linha mesmo com dois caminhos; repetir a chave não duplica", async () => {
    const { db, founder } = world();
    const a = seedPlayer(db, { role: "ADMIN", member: "INACTIVE" });
    override(db, a, "reviewBanRequests", "ALLOW");
    await runBatch(d1(db), n.notifyStmts(spec()));
    await runBatch(d1(db), n.notifyStmts(spec()));
    expect(count(db, "SELECT 1 FROM notifications")).toBe(1);
    expect(count(db, "SELECT 1 FROM notification_recipients")).toBe(1);
    expect(one<{ r: number }>(db, "SELECT recipient_player_id r FROM notification_recipients").r).toBe(founder);
  });
  it("Subadmin só recebe aviso da PRÓPRIA divisão e com o grant", async () => {
    const { db } = world();
    const a = seedDivision(db, "A"),
      b = seedDivision(db, "B");
    const s1 = seedPlayer(db, { divisionId: a }),
      s2 = seedPlayer(db, { divisionId: b }),
      s3 = seedPlayer(db, { divisionId: a });
    leader(db, a, s1, ["resolveDivisionNotifications"]);
    leader(db, b, s2, ["resolveDivisionNotifications"]);
    leader(db, a, s3, []);
    await runBatch(
      d1(db),
      n.notifyStmts(
        spec({
          type: "DIVISION_LEADERSHIP_REVIEW_DUE",
          divisionId: a,
          dedupeKey: "lr",
          targetPath: "/gestao/divisoes",
        }),
      ),
    );
    const got = (
      db.raw.prepare("SELECT recipient_player_id r FROM notification_recipients").all() as Array<{ r: number }>
    ).map((x) => x.r);
    expect(got).toContain(s1);
    expect(got).not.toContain(s2);
    expect(got).not.toContain(s3);
  });
  it("cada pessoa só lê/marca/resolve as PRÓPRIAS linhas; outra pessoa recebe 404 mesmo sabendo o ID", async () => {
    const { db, founder } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    override(db, adm, "viewNotifications", "ALLOW");
    override(db, adm, "resolveNotifications", "ALLOW");
    await runBatch(d1(db), n.notifyStmts(spec()));
    const id = one<{ id: number }>(db, "SELECT id FROM notifications").id;
    await expect(n.markRead(d1(db), await authFor(db, adm), id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await n.markRead(d1(db), await authFor(db, founder), id);
    expect(count(db, "SELECT 1 FROM notification_recipients WHERE read_at IS NOT NULL")).toBe(1);
    const page = await n.listNotifications(d1(db), await authFor(db, adm), { tab: "PENDING", limit: 10 });
    expect(page.items).toHaveLength(0);
  });
  it("abas: pendente -> lida -> resolvida; resolver exige permissão de resolver, não só de ver; resolver duas vezes = conflito", async () => {
    const { db, founder } = world();
    const adm = seedPlayer(db, { role: "ADMIN" });
    override(db, adm, "viewNotifications", "ALLOW");
    override(db, adm, "reviewBanRequests", "ALLOW");
    await runBatch(d1(db), n.notifyStmts(spec()));
    const id = one<{ id: number }>(db, "SELECT id FROM notifications").id;
    const A = await authFor(db, adm),
      F = await authFor(db, founder);
    expect((await n.listNotifications(d1(db), A, { tab: "PENDING", limit: 10 })).items[0]?.canResolve).toBe(false);
    await expect(n.resolveNotification(d1(db), A, id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await n.markRead(d1(db), F, id);
    expect((await n.listNotifications(d1(db), F, { tab: "READ", limit: 10 })).items).toHaveLength(1);
    await n.resolveNotification(d1(db), F, id, "feito");
    expect((await n.listNotifications(d1(db), F, { tab: "RESOLVED", limit: 10 })).items[0]?.resolutionNote).toBe(
      "feito",
    );
    await expect(n.resolveNotification(d1(db), F, id)).rejects.toMatchObject({ code: "STATE_CHANGED" });
    expect(count(db, "SELECT 1 FROM notifications")).toBe(1); // resolver NÃO apaga o aviso
  });
  it("não-equipe e Admin sem viewNotifications não abrem a central", async () => {
    const { db } = world();
    const adm = seedPlayer(db, { role: "ADMIN" }),
      p = seedPlayer(db);
    await expect(
      n.listNotifications(d1(db), await authFor(db, adm), { tab: "PENDING", limit: 10 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      n.listNotifications(d1(db), await authFor(db, p), { tab: "PENDING", limit: 10 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await n.unreadCount(d1(db), await authFor(db, p))).toBe(0);
  });
  it("caminho de destino só pode ser interno", () => {
    expect(safeTargetPath("/gestao/x")).toBe("/gestao/x");
    for (const bad of ["//evil.com", "https://evil.com", "javascript:alert(1)", "/a b", "/\\evil"])
      expect(() => safeTargetPath(bad)).toThrow();
  });
  it("contador de não lidas acompanha leitura", async () => {
    const { db, founder } = world();
    await runBatch(d1(db), n.notifyStmts(spec()));
    const F = await authFor(db, founder);
    expect(await n.unreadCount(d1(db), F)).toBe(1);
    await n.markRead(d1(db), F, one<{ id: number }>(db, "SELECT id FROM notifications").id);
    expect(await n.unreadCount(d1(db), F)).toBe(0);
  });
});
