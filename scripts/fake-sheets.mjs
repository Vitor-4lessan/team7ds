// Planilha FALSA para testar a integração no seu computador, sem Google.
// Roda o MESMO sheets/Code.gs que vai para o Apps Script, com o Google simulado em memória, e recebe
// os envios do Worker por HTTP. Abra http://localhost:8788 para ver as abas "Membros", "Divisões" e "Histórico".
//
// Uso (PowerShell):   node scripts/fake-sheets.mjs
// No .dev.vars:       SHEETS_WEBAPP_URL=http://localhost:8788/exec     (SHEETS_HMAC_SECRET é lido do .dev.vars)
// Para provar a falha: pare este programa; o Worker tenta de novo (backoff) e o estado vira "Com falha".
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT ?? 8788);

function readDevVars() {
  const file = path.join(root, ".dev.vars");
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#")) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}
const SECRET = process.env.SHEETS_HMAC_SECRET ?? readDevVars().SHEETS_HMAC_SECRET;
if (!SECRET) {
  console.error("Defina SHEETS_HMAC_SECRET no .dev.vars (ou na variável de ambiente) antes de iniciar.");
  process.exit(1);
}

// ---- Google simulado (o mesmo modelo de sheets/fake-google.ts) ----
class FakeSheet {
  rows = [];
  maxRows = 1000;
  constructor(name) {
    this.name = name;
  }
  getLastRow() {
    let last = 0;
    this.rows.forEach((r, i) => r?.some((v) => v !== "" && v !== undefined) && (last = i + 1));
    return last;
  }
  getLastColumn() {
    return this.rows.reduce((m, r) => Math.max(m, r ? r.length : 0), 0);
  }
  getMaxRows() {
    return this.maxRows;
  }
  insertRowsAfter(_after, n) {
    this.maxRows += n;
  }
  setFrozenRows() {}
  getRange(row, col, nRows = 1, nCols = 1) {
    const rows = this.rows;
    if (row + nRows - 1 > this.maxRows) throw new Error("Intervalo fora dos limites da aba");
    return {
      setValues(values) {
        values.forEach((v, i) => {
          const cur = rows[row - 1 + i] ?? [];
          v.forEach(
            (cell, j) => (cur[col - 1 + j] = typeof cell === "string" && cell.startsWith("'") ? cell.slice(1) : cell),
          );
          for (let j = 0; j < cur.length; j++) if (cur[j] === undefined) cur[j] = "";
          rows[row - 1 + i] = cur;
        });
      },
      getValues() {
        const out = [];
        for (let i = 0; i < nRows; i++) {
          const r = rows[row - 1 + i] ?? [];
          out.push(Array.from({ length: nCols }, (_, j) => r[col - 1 + j] ?? ""));
        }
        return out;
      },
    };
  }
}
const sheets = new Map();
// Estrutura real da planilha do clã (título na linha 1, cabeçalhos na linha 2, dados a partir da 3).
const LAYOUT = {
  Membros: [
    "Planilha Membros | 7DS E-SPORTS",
    [
      "ID",
      "Data de Cadastro",
      "UID do Blood",
      "Nick do Blood",
      "Usuário Discord",
      "Exibição Discord",
      "Numero WhatsApp",
      "Nome WhatsApp",
      "Idade",
      "Dispositivo",
      "WH✓",
      "DS✓",
      "CLÃ ✓",
      "TAG✓",
      "Ativo/Inativo✓",
      "Pontuação",
      "Estado",
      "Cargo",
      "Divisão",
    ],
  ],
  Divisões: [
    "Planilha Divisões | 7DS E-SPORTS",
    ["ID", "Nome", "Descrição", "Líder 1", "Líder 2", "Quantidade de membros", "Capacidade", "Situação"],
  ],
  Histórico: ["Planilha Divisões | 7DS E-SPORTS", ["ID", "UID", "Nick", "Tipo", "Descrição", "Responsável", "Data"]],
};
for (const [name, [title, headers]] of Object.entries(LAYOUT)) {
  const sh = new FakeSheet(name);
  sh.rows[0] = [title];
  sh.rows[1] = headers;
  sheets.set(name, sh);
}
const ctx = {
  Date,
  JSON,
  Math,
  String,
  Number,
  Array,
  Object,
  Error,
  RegExp,
  ContentService: {
    MimeType: { JSON: "json" },
    createTextOutput: (t) => ({
      text: t,
      setMimeType() {
        return this;
      },
    }),
  },
  PropertiesService: {
    getScriptProperties: () => ({ getProperty: (k) => (k === "SHEETS_HMAC_SECRET" ? SECRET : null), setProperty() {} }),
  },
  Utilities: {
    computeHmacSha256Signature: (msg, key) =>
      Array.from(createHmac("sha256", key).update(msg).digest()).map((b) => (b > 127 ? b - 256 : b)),
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  SpreadsheetApp: {
    flush() {},
    getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets.get(n) ?? null }),
  },
};
vm.createContext(ctx);
vm.runInContext(readFileSync(path.join(root, "sheets", "Code.gs"), "utf8"), ctx);

const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
function page() {
  const parts = [...sheets.values()].map(
    (s) =>
      `<h2>${esc(s.name)} (${Math.max(0, s.rows.length - 2)} linhas de dados)</h2><table border="1" cellpadding="4" style="border-collapse:collapse;font:12px monospace">` +
      s.rows
        .map((r, i) => `<tr>${r.map((c) => (i < 2 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join("")}</tr>`)
        .join("") +
      "</table>",
  );
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><title>Planilha falsa</title><body style="font-family:sans-serif"><h1>Planilha falsa do 7DS</h1><p>Atualiza sozinha a cada 5 s. Um apóstrofo no começo de um valor é o texto literal (como no Google).</p>${parts.join("") || "<p>Nada recebido ainda.</p>"}`;
}

createServer((req, res) => {
  if (req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const out = ctx.doPost({ postData: { contents: body } }).text;
      console.log(new Date().toLocaleTimeString("pt-BR"), "POST", out.slice(0, 160));
      res.writeHead(200, { "Content-Type": "application/json" }).end(out);
    });
  } else if (req.url === "/exec") {
    res.writeHead(200, { "Content-Type": "application/json" }).end(ctx.doGet().text);
  } else {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page());
  }
}).listen(PORT, "127.0.0.1", () => console.log(`Planilha falsa em http://localhost:${PORT}  (envios em /exec)`));
