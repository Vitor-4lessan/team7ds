import { z } from "zod";

/**
 * O Zod 4 compila os esquemas com `new Function(...)` (mais rápido) e, antes, TESTA se isso é permitido. Com a nossa CSP
 * (sem 'unsafe-eval', de propósito) o navegador bloqueia o teste e registra "script-src bloqueou eval" no console, mesmo
 * que o Zod trate o erro e siga em frente. `jitless` desliga o teste e usa o caminho normal, sem eval.
 *
 * Este módulo precisa ser o PRIMEIRO import do `main.tsx`, antes de qualquer esquema ser criado.
 */
z.config({ jitless: true });
