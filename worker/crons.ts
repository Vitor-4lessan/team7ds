// Textos dos gatilhos de cron. Ficam FORA de worker/index.ts de propósito: o módulo de entrada do Worker só pode exportar
// manipuladores (o workerd recusa qualquer outra exportação e o Worker nem sobe). Precisam ser IGUAIS aos de wrangler.jsonc
// (conferido por teste em worker/test-node/crons.test.ts).
export const CRON_RECONCILE = "*/5 * * * *";
export const CRON_OUTBOX = "1,6,11,16,21,26,31,36,41,46,51,56 * * * *";
export const CRON_CLEANUP = "0 6 * * *";
