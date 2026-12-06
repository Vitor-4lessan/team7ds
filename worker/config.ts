// Parâmetros da seção 10 da arquitetura do back-end.
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const CONFIG = {
  session: {
    player: { idleMs: 7 * DAY, absoluteMs: 30 * DAY },
    staff: { idleMs: 12 * HOUR, absoluteMs: 7 * DAY },
    touchEveryMs: 10 * MIN,
    tokenBytes: 32,
    maxPerPlayer: 5, // ao entrar, as sessões mais antigas além deste número são apagadas
  },
  login: {
    maxFailsPerUid: 10, // por UID **e** IP (a chave é uid:<uid>:<ip>), para ninguém trancar a conta alheia de longe
    maxFailsPerIp: 30,
    windowMs: 15 * MIN,
    lockMs: 15 * MIN,
  },
  register: { maxPerIp: 10, windowMs: HOUR },
  outbox: {
    batchSize: 20,
    baseDelayMs: MIN,
    maxDelayMs: 6 * HOUR,
    jitter: 0.2,
    maxTries: 10,
    sentRetentionMs: 7 * DAY,
    requestTimeoutMs: 15_000,
  },
  sheet: { signatureWindowMs: 5 * MIN },
  cleanup: { throttleRetentionMs: DAY, sessionRetentionMs: DAY },
  fillSlotsRetries: 3,
  cookie: { secureName: "__Host-t7ds_sid", devName: "t7ds_sid" },
} as const;
