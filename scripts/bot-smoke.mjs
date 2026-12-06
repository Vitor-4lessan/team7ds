// Smoke do bot SEM rede e SEM discord.js: sobe o laço real com um Discord simulado e uma API simulada (HTTP via fetch falso),
// entrega uma tarefa de cada tipo e confere cargos, mensagem, conclusão e falha com código fixo. Executa o TypeScript do bot
// direto no Node (remoção de tipos; Node >= 22.18). Saída 0 = ok.
import { parseIds } from "../bot/src/core/ids.ts";
import { createApiV2 } from "../bot/src/core/client.ts";
import { createLoop } from "../bot/src/core/loop.ts";

const GUILD = "100000000000000001";
const USER = "600000000000000001";
const R = {
  community: "200000000000000001",
  clan: "200000000000000002",
  admins: "200000000000000003",
  rec: ["300000000000000001", "300000000000000002", "300000000000000003", "300000000000000004", "300000000000000005"],
  div: "400000000000000001",
};
const { ids } = parseIds(
  {
    roles: { community: R.community, clan: R.clan, admins: R.admins, recruitment: R.rec },
    divisions: { 1: { memberRoleId: R.div, chatChannelId: "500000000000000001" } },
    channels: { staffNotice: "500000000000000005" },
  },
  GUILD,
);

const roles = new Set([R.rec[0]]);
const sent = [];
const port = {
  getMember: async () => ({ id: USER, roleIds: new Set(roles) }),
  addRoles: async (_u, r) => r.forEach((x) => roles.add(x)),
  removeRoles: async (_u, r) => r.forEach((x) => roles.delete(x)),
  kick: async () => {},
  sendMessage: async (ch, content) => void sent.push({ ch, content }),
  canManageRoles: async () => true,
  canKick: async () => true,
};

const jobs = [
  {
    id: 1,
    kind: "RECONCILE_MEMBER",
    leaseToken: "tok-aaaaaaaa",
    attempt: 1,
    payload: {},
    data: {
      identity: "CONFIRMED",
      discordUserId: USER,
      desired: ["COMMUNITY", "CLAN", "DIVISION:1"],
      recruitment: "REMOVE",
    },
  },
  {
    id: 2,
    kind: "REGISTRATION_NOTICE",
    leaseToken: "tok-bbbbbbbb",
    attempt: 1,
    payload: {},
    data: { code: "7DS-C0001", nick: "Novato", uid: "10000001", commPlatform: "DISCORD", at: "agora" },
  },
  {
    id: 3,
    kind: "RECONCILE_MEMBER",
    leaseToken: "tok-cccccccc",
    attempt: 1,
    payload: {},
    data: { identity: "CONFIRMED", discordUserId: USER, desired: ["SUBADMIN:9"], recruitment: "REMOVE" },
  },
];
const log = { completed: [], failed: [], heartbeats: 0, auth: new Set() };
const fakeFetch = async (url, init) => {
  const u = new URL(url);
  log.auth.add(new Headers(init.headers).get("authorization"));
  const body = init.body ? JSON.parse(init.body) : {};
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
  if (u.pathname === "/api/bot/discord/jobs")
    return json({ jobs: log.completed.length + log.failed.length === 0 ? jobs : [] });
  if (/\/complete$/.test(u.pathname)) {
    log.completed.push(Number(u.pathname.split("/")[5]));
    return json({ ok: true });
  }
  if (/\/fail$/.test(u.pathname)) {
    log.failed.push([Number(u.pathname.split("/")[5]), body.errorCode]);
    return json({ outcome: "DEAD" });
  }
  if (u.pathname === "/api/bot/discord/heartbeat") {
    log.heartbeats++;
    return json({ ok: true });
  }
  return json({}, 404);
};

const api = createApiV2({ apiUrl: "https://site.invalid", botApiKey: "chave-de-teste-nao-real" }, fakeFetch);
const loop = createLoop({
  api,
  exec: { port, ids, settings: async () => null, reportWelcome: async () => undefined },
  guildId: GUILD,
  botId: "smoke",
  version: "smoke",
  startedAt: 1,
  idsProblems: [],
  log: { info() {}, warn() {}, error() {} },
});
await loop.beat();
await loop.tick();

const checks = [
  [
    "cargos reconciliados (recrutamento removido; 👥, clã e divisão adicionados)",
    [...roles].sort().join() === [R.community, R.clan, R.div].sort().join(),
  ],
  ["tarefas 1 e 2 concluídas", log.completed.join() === "1,2"],
  [
    "tarefa 3 (cargo sem ID configurado) falhou com CONFIG_MISSING",
    JSON.stringify(log.failed) === JSON.stringify([[3, "CONFIG_MISSING"]]),
  ],
  [
    "aviso de cadastro foi ao canal da equipe, sem contato",
    sent.length === 1 && sent[0].ch === "500000000000000005" && !/whatsapp|nome/i.test(sent[0].content),
  ],
  ["batimento enviado", log.heartbeats === 1],
  ["todas as chamadas levaram Bearer", log.auth.size === 1 && [...log.auth][0] === "Bearer chave-de-teste-nao-real"],
];
let bad = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "OK  " : "FALHOU"} ${name}`);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
