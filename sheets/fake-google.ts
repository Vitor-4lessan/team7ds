// Google simulado (SpreadsheetApp, LockService, PropertiesService, Utilities) para executar o Code.gs REAL em Node.
// Usado pelo teste do Apps Script e pelo teste de fluxo cruzado (Worker -> planilha). Sem credenciais, sem rede.
//
// Fidelidade ao que importa para os testes:
//  - gravar texto "como se digitado" (USER_ENTERED): apóstrofo inicial vira texto; "=..." vira FÓRMULA (registrada em
//    `formulas`); texto só de dígitos sem apóstrofo vira NÚMERO (perde zeros à esquerda);
//  - ler fora dos limites da aba lança erro (como no Google);
//  - registro de TODA gravação (`writes`) para provar que colunas proibidas (P, T–W, C) nunca são tocadas;
//  - contadores de chamadas (`ops`) para os testes de desempenho.
/// <reference types="node" />
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

export const SECRET = "segredo-hmac-de-teste";
const source = readFileSync(path.resolve(import.meta.dirname, "Code.gs"), "utf8");

export type Cell = unknown;
export interface WriteRecord {
  row: number;
  col: number;
  nRows: number;
  nCols: number;
}

export class FakeSheet {
  rows: Cell[][] = [];
  frozen = 0;
  maxRows = 1000;
  /** fórmulas por célula ("linha,coluna"); a grade guarda o valor "calculado" (0) */
  formulas = new Map<string, string>();
  writes: WriteRecord[] = [];
  /** chamadas à API da planilha (cada uma custa tempo no Google): usadas pelos testes de desempenho */
  ops = { getValues: 0, setValues: 0, cellsRead: 0, cellsWritten: 0, insertRows: 0 };
  constructor(public name: string) {}
  setName(n: string) {
    this.name = n;
  }
  private lastRowCol() {
    let lr = 0;
    let lc = 0;
    this.rows.forEach((r, i) => {
      if (!r) return;
      r.forEach((v, j) => {
        if (v !== "" && v !== undefined && v !== null) {
          lr = Math.max(lr, i + 1);
          lc = Math.max(lc, j + 1);
        }
      });
    });
    return { lr, lc };
  }
  getLastColumn() {
    return this.lastRowCol().lc;
  }
  getLastRow() {
    return this.lastRowCol().lr;
  }
  getMaxRows() {
    return this.maxRows;
  }
  insertRowsAfter(after: number, n: number) {
    this.ops.insertRows++;
    if (after > this.maxRows) throw new Error("fora dos limites");
    this.maxRows += n;
  }
  setFrozenRows(n: number) {
    this.frozen = n;
  }
  /** Preenche uma célula (dados do dono, painel etc.) sem passar pelo script. */
  seed(row: number, col: number, value: Cell, formula?: string) {
    const r = this.rows[row - 1] ?? [];
    r[col - 1] = value;
    for (let j = 0; j < r.length; j++) if (r[j] === undefined) r[j] = "";
    this.rows[row - 1] = r;
    if (formula) this.formulas.set(`${row},${col}`, formula);
  }
  cell(row: number, col: number): Cell {
    return (this.rows[row - 1] ?? [])[col - 1] ?? "";
  }
  /** Linhas de dados (a partir da 3) como texto, para os testes. */
  getRange(row: number, col: number, nRows = 1, nCols = 1) {
    const self = this;
    if (row < 1 || col < 1 || nRows < 1 || nCols < 1 || row + nRows - 1 > self.maxRows) throw new Error("Intervalo fora dos limites da aba");
    return {
      setValues(values: Cell[][]) {
        self.ops.setValues++;
        if (values.length !== nRows || values.some((v) => v.length !== nCols)) throw new Error("Dimensões não conferem");
        self.writes.push({ row, col, nRows, nCols });
        values.forEach((v, i) => {
          const cur = self.rows[row - 1 + i] ?? [];
          v.forEach((cell, j) => {
            self.ops.cellsWritten++;
            const key = `${row + i},${col + j}`;
            self.formulas.delete(key);
            let stored: Cell = cell;
            if (typeof cell === "string") {
              if (cell.startsWith("'")) stored = cell.slice(1);
              else if (/^[=+\-@]/.test(cell)) {
                self.formulas.set(key, cell);
                stored = 0;
              } else if (/^-?\d+(\.\d+)?$/.test(cell)) stored = Number(cell);
            }
            cur[col - 1 + j] = stored;
          });
          for (let j = 0; j < cur.length; j++) if (cur[j] === undefined) cur[j] = "";
          self.rows[row - 1 + i] = cur;
        });
      },
      getValues() {
        self.ops.getValues++;
        self.ops.cellsRead += nRows * nCols;
        const out: Cell[][] = [];
        for (let i = 0; i < nRows; i++) {
          const r = self.rows[row - 1 + i] ?? [];
          const line: Cell[] = [];
          for (let j = 0; j < nCols; j++) line.push(r[col - 1 + j] ?? "");
          out.push(line);
        }
        return out;
      },
    };
  }
}

export const MEMBER_HEADERS = [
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
];
export const DIVISION_HEADERS = ["ID", "Nome", "Descrição", "Líder 1", "Líder 2", "Quantidade de membros", "Capacidade", "Situação"];
export const HISTORY_HEADERS = ["ID", "UID", "Nick", "Tipo", "Descrição", "Responsável", "Data"];
export const PANEL_LABELS = [
  "Total de cadastros",
  "Discord preenchido",
  "WhatsApp preenchido",
  "Apenas WhatsApp",
  "Apenas Discord",
  "Sem contato",
  "Com tag",
  "Sem tag",
  "Com clã",
  "Sem clã",
  "Menores de 18",
  "18 ou mais",
  "Ativos",
  "Inativos",
];
export const PANEL_FORMULA = (i: number) => `=COUNTA($A$3:$A$9195)/*${i}*/`;

/** Monta as três abas com a estrutura REAL da planilha do dono (PlanilhaTeam7DS.xlsx): títulos, cabeçalhos na linha 2 (alguns com TAB
 * na frente, como no arquivo real), coluna T vazia e painel dinâmico em U1:V15 (rótulos em U, fórmulas em V). */
export function buildSpreadsheet() {
  const members = new FakeSheet("Membros");
  members.seed(1, 1, "Planilha Membros | 7DS E-SPORTS");
  MEMBER_HEADERS.forEach((h, i) => members.seed(2, i + 1, h));
  members.seed(1, 21, "PAINEL DINÂMICO"); // U1:V15 — título em U1, rótulos em U2..U15 e fórmulas em V2..V15
  PANEL_LABELS.forEach((l, i) => {
    members.seed(2 + i, 21, l);
    members.seed(2 + i, 22, 0, PANEL_FORMULA(i));
  });
  members.maxRows = 1000;
  const divisions = new FakeSheet("Divisões");
  divisions.seed(1, 1, "Planilha Divisões | 7DS E-SPORTS");
  DIVISION_HEADERS.forEach((h, i) => divisions.seed(2, i + 1, [1, 4, 7].includes(i) ? `\t${h}` : h)); // TAB na frente, como no arquivo real
  const history = new FakeSheet("Histórico");
  history.seed(1, 1, "Planilha Divisões | 7DS E-SPORTS"); // título errado de origem: o script corrige
  HISTORY_HEADERS.forEach((h, i) => history.seed(2, i + 1, i === 2 ? h : `\t${h}`)); // TAB na frente, como no arquivo real
  return [members, divisions, history];
}

export function load(
  opts: {
    secret?: string | null;
    locks?: { acquired: number; released: number };
    /** abas prontas (padrão: a estrutura real); [] = planilha sem nenhuma aba */
    sheets?: FakeSheet[];
    /** falha injetada: executada a cada setValues (para testar a recuperação) */
    failWrites?: (sheet: FakeSheet) => boolean;
    props?: Record<string, string>;
  } = {},
) {
  const sheets = new Map<string, FakeSheet>(); // chave interna; o nome real pode mudar (renomear aba)
  for (const s of opts.sheets ?? buildSpreadsheet()) sheets.set(s.name, s);
  const props = new Map<string, string>(Object.entries(opts.props ?? {}));
  const locks = opts.locks ?? { acquired: 0, released: 0 };
  if (opts.failWrites) {
    for (const s of sheets.values()) {
      const orig = s.getRange.bind(s);
      s.getRange = ((row: number, col: number, nr?: number, nc?: number) => {
        const r = orig(row, col, nr, nc);
        const set = r.setValues;
        r.setValues = (v: Cell[][]) => {
          if (opts.failWrites!(s)) throw new Error("Serviço do Google indisponível");
          set(v);
        };
        return r;
      }) as typeof s.getRange;
    }
  }
  const spreadsheet = {
    getSheetByName: (n: string) => [...sheets.values()].find((s) => s.name === n) ?? null,
    insertSheet: (n: string) => {
      const s = new FakeSheet(n);
      sheets.set(n, s);
      return s;
    },
  };
  const ctx: Record<string, unknown> = {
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
      createTextOutput: (t: string) => ({
        text: t,
        setMimeType() {
          return this;
        },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) =>
          k === "SHEETS_HMAC_SECRET" ? (opts.secret === null ? null : (opts.secret ?? SECRET)) : (props.get(k) ?? null),
        setProperty: (k: string, v: string) => {
          props.set(k, v);
        },
      }),
    },
    Utilities: {
      computeHmacSha256Signature: (msg: string, key: string) =>
        Array.from(createHmac("sha256", key).update(msg).digest()).map((b: number) => (b > 127 ? b - 256 : b)), // bytes com sinal, como no Google
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {
          locks.acquired++;
        },
        releaseLock: () => {
          locks.released++;
        },
      }),
    },
    SpreadsheetApp: {
      flush() {},
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
    },
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  const doPost = ctx.doPost as (e: unknown) => { text: string };
  const send = (body: unknown) =>
    JSON.parse(doPost({ postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } }).text);
  const sheet = (name: string) => {
    const s = [...sheets.values()].find((x) => x.name === name);
    if (!s) throw new Error(`aba ${name} não existe`);
    return s;
  };
  return { sheets, sheet, send, locks, props, doGet: ctx.doGet as () => { text: string } };
}

/** Assinatura igual à do Worker: hex(HMAC-SHA256(segredo, ts + "." + payload)). */
export const sign = (items: unknown[], ts = Date.now(), secret = SECRET) => {
  const payload = JSON.stringify({ items });
  return { ts, payload, sig: createHmac("sha256", secret).update(`${ts}.${payload}`).digest("hex") };
};
