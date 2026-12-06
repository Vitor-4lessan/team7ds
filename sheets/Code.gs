/**
 * TEAM7DS — Espelho da planilha de gestão (Google Apps Script, aplicativo da Web).
 *
 * O banco D1 do Worker é a ÚNICA fonte oficial. Esta planilha é um ESPELHO de mão única (Worker -> planilha): nada que
 * for digitado aqui volta para o site. O script recebe lotes assinados e escreve TRÊS abas de estrutura fixa:
 *
 *  - "Membros"   linha 1 título, linha 2 cabeçalhos A–S, dados da linha 3 até a 9195 (limite das fórmulas do painel).
 *                Grava SÓ as colunas A–O e Q–S. NUNCA toca em P (Pontuação) nem em T–W (T livre; painel dinâmico em U:V).
 *  - "Divisões"  linha 2 cabeçalhos A–H. Grava A, B e D–H. NUNCA toca em C (Descrição, preenchida à mão).
 *  - "Histórico" linha 2 cabeçalhos A–G. SÓ ACRESCENTA: evento já existente (mesmo ID) é ignorado; nunca sobrescreve.
 *
 * REGRAS (cada uma tem teste em sheets/code.test.ts):
 *  - Cabeçalhos da linha 2 são validados antes de qualquer escrita (espaços, acentos, caracteres invisíveis e variações do
 *    "✓" são tolerados; coluna trocada de lugar ou renomeada recusa o lote INTEIRO com o nome da coluna). Nada é gravado.
 *  - Índices de coluna nunca são "números mágicos" espalhados: vêm das tabelas TABS abaixo.
 *  - Nunca apaga nem limpa intervalos: só grava células específicas. Fórmulas, formatação, validações e o painel ficam.
 *  - Só grava o que MUDOU (relê a linha do D1 contra a planilha): reprocessar o mesmo lote não grava nada.
 *  - Gravações em lote: linhas novas de cada aba vão em uma chamada por grupo de colunas.
 *  - Lista FECHADA de campos por tipo de item; tipos, tamanhos e vocabulário validados; campo desconhecido é recusado.
 *  - Nunca aceita ID do Discord (sequência de 17+ dígitos), senha, chave, sal, hash, token, segredo ou e-mail.
 *  - Injeção de fórmula: texto que começa com = + - @ é gravado como texto literal (prefixo de apóstrofo). Texto só de
 *    dígitos também (senão a planilha o converteria em número e perderia zeros à esquerda).
 *  - Controle de concorrência: LockService (um envio por vez) + operações idempotentes.
 *  - Falha por item: o resultado volta item a item; o Worker tenta de novo só os que falharam.
 *
 * SEGURANÇA: o aplicativo é acessível a "qualquer pessoa" (o Google não deixa o Worker se autenticar de outra forma),
 * então a proteção vem da ASSINATURA. O doPost não recebe cabeçalhos; o corpo é { ts, payload, sig }, onde payload é um
 * TEXTO JSON e sig = hex(HMAC-SHA-256(SHEETS_HMAC_SECRET, ts + "." + payload)). O script recalcula a assinatura sobre o
 * texto recebido, recusa se não bater ou se ts estiver a mais de 5 minutos, e só então interpreta o JSON. O segredo fica
 * em Propriedades do script (Configurações do projeto > Propriedades do script), nunca no código.
 * LIMITE CONHECIDO: sem nonce, um envio assinado capturado pode ser reenviado dentro da janela de 5 minutos. É inofensivo:
 * toda operação é idempotente e o canal é HTTPS.
 *
 * PROPRIEDADES DO SCRIPT: SHEETS_HMAC_SECRET (obrigatória); SPREADSHEET_ID (opcional: só se o script NÃO estiver
 * vinculado à planilha).
 */

var SIGNATURE_WINDOW_MS = 5 * 60 * 1000;
var LOCK_WAIT_MS = 30000;
var MAX_BODY_CHARS = 262144; // 256 KB: o Worker envia no máximo 20 itens (~10 KB)
var MAX_ITEMS = 50;
var FIRST_ROW = 3; // linha 1 = título, linha 2 = cabeçalhos
var HEADER_ROW = 2;
var MEMBERS_LAST_ROW = 9195; // as fórmulas do painel contam até esta linha: nunca escrever além dela
var WRONG_HISTORY_TITLE = 'Planilha Divisões | 7DS E-SPORTS'; // título errado conhecido da aba Histórico
var YES_NO = ['Sim', 'Não'];

/**
 * Estrutura das abas. `headers` = cabeçalho esperado de cada coluna (A, B, C...). `fields` mapeia o campo do Worker para a
 * coluna (1 = A). `groups` = intervalos contíguos de colunas que o script PODE gravar (as outras nunca são tocadas).
 */
var TABS = {
  members: {
    name: 'Membros',
    keyCol: 1,
    keyField: 'id',
    lastRow: MEMBERS_LAST_ROW,
    headers: [
      'ID', 'Data de Cadastro', 'UID do Blood', 'Nick do Blood', 'Usuário Discord', 'Exibição Discord', 'Numero WhatsApp',
      'Nome WhatsApp', 'Idade', 'Dispositivo', 'WH✓', 'DS✓', 'CLÃ ✓', 'TAG✓', 'Ativo/Inativo✓', 'Pontuação', 'Estado', 'Cargo',
      'Divisão'
    ],
    groups: [[1, 15], [17, 19]], // A–O e Q–S; P (Pontuação) fica de fora
    uniqueCol: 3, // UID do Blood: nunca duas linhas com o mesmo UID
    fields: {
      id: { col: 1, type: 'code' },
      createdAt: { col: 2, type: 'date' },
      uid: { col: 3, type: 'uid' },
      nick: { col: 4, type: 'text', max: 64 },
      discordUsername: { col: 5, type: 'text', max: 64, nullable: true },
      discordDisplay: { col: 6, type: 'text', max: 64, nullable: true },
      whatsappNumber: { col: 7, type: 'text', max: 32, nullable: true },
      whatsappName: { col: 8, type: 'text', max: 100, nullable: true },
      age: { col: 9, type: 'int', min: 0, max: 120, nullable: true },
      device: { col: 10, type: 'enum', values: ['Mobile', 'Computador', 'Ambos'] },
      whatsappJoined: { col: 11, type: 'enum', values: YES_NO },
      discordJoined: { col: 12, type: 'enum', values: YES_NO },
      inGameClan: { col: 13, type: 'enum', values: YES_NO },
      gameTagApplied: { col: 14, type: 'enum', values: YES_NO },
      active: { col: 15, type: 'enum', values: YES_NO },
      state: { col: 17, type: 'text', max: 80 },
      role: { col: 18, type: 'enum', values: ['Fundador', 'Administrador', 'Subadmin', 'Membro', 'Candidato', 'Banido'] },
      division: { col: 19, type: 'text', max: 64, nullable: true }
    }
  },
  divisions: {
    name: 'Divisões',
    keyCol: 1,
    keyField: 'id',
    headers: ['ID', 'Nome', 'Descrição', 'Líder 1', 'Líder 2', 'Quantidade de membros', 'Capacidade', 'Situação'],
    groups: [[1, 2], [4, 8]], // C (Descrição) fica de fora
    fields: {
      id: { col: 1, type: 'int', min: 1, max: 2147483647 },
      name: { col: 2, type: 'text', max: 64 },
      leader1: { col: 4, type: 'text', max: 64, nullable: true },
      leader2: { col: 5, type: 'text', max: 64, nullable: true },
      members: { col: 6, type: 'int', min: 0, max: 100000 },
      capacity: { col: 7, type: 'int', min: 1, max: 100 },
      status: { col: 8, type: 'enum', values: ['ativa', 'inativa'] }
    }
  },
  history: {
    name: 'Histórico',
    keyCol: 1,
    keyField: 'id',
    appendOnly: true,
    headers: ['ID', 'UID', 'Nick', 'Tipo', 'Descrição', 'Responsável', 'Data'],
    groups: [[1, 7]],
    fields: {
      id: { col: 1, type: 'int', min: 1, max: 9007199254740991 },
      uid: { col: 2, type: 'uid' },
      nick: { col: 3, type: 'text', max: 64 },
      type: { col: 4, type: 'text', max: 80 },
      description: { col: 5, type: 'text', max: 500, nullable: true },
      actor: { col: 6, type: 'text', max: 64 },
      at: { col: 7, type: 'date' }
    }
  }
};

var KIND_TAB = { ROW: 'members', DIVISION: 'divisions', EVENT: 'history' };

// Nunca aceitos como NOME de campo (senha, chave, sal, token, e-mail, ID do Discord...).
var FORBIDDEN_FIELD = /pass|senha|key|chave|salt|hash|token|secret|pepper|e-?mail|user-?id|snowflake|discord_?id/i;
// ID do Discord (Snowflake de 17 a 20 dígitos): NUNCA vai para a planilha, em nenhum campo.
var SNOWFLAKE_RUN = /[0-9]{17,}/;

// ---------------------------------------------------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------------------------------------------------

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function toHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function colLetter_(n) {
  var s = '';
  while (n > 0) {
    var m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

/** Comparação de cabeçalho: ignora espaços, maiúsculas, acentos, caracteres invisíveis e a variante do "✓". */
function normHeader_(v) {
  var s = v === null || v === undefined ? '' : String(v);
  s = s.replace(/[\t\n\r\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, ' ');
  s = s.replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFE00-\uFE0F\uFEFF]/g, '');
  s = s.replace(/[✔✅☑]/g, '✓');
  if (s.normalize) s = s.normalize('NFD');
  s = s.replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/\s+/g, '');
  return s;
}

/** O cabeçalho confere se é igual ao esperado, ou se é o esperado seguido de uma anotação entre parênteses. */
function headerMatches_(actual, expected) {
  var a = normHeader_(actual);
  var e = normHeader_(expected);
  if (!e || !a) return false;
  return a === e || a.indexOf(e + '(') === 0;
}

/** Texto livre: remove controle e caracteres invisíveis/que invertem o texto, normaliza (NFC) e apara. */
function cleanText_(s) {
  s = String(s);
  s = s.replace(/[\t\n\r\u2028\u2029]/g, ' ');
  s = s.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '');
  if (s.normalize) s = s.normalize('NFC');
  return s.replace(/^\s+|\s+$/g, '');
}

/**
 * Texto que começa com = + - @ é gravado como texto literal (sem executar fórmula). Texto só de dígitos (UID, número do
 * WhatsApp) também: sem o apóstrofo a planilha o converteria em número e perderia zeros à esquerda.
 */
function literal_(s) {
  return /^[=+\-@]/.test(s) || /^[0-9]+$/.test(s) ? "'" + s : s;
}

// ---------------------------------------------------------------------------------------------------------------------
// Autenticação
// ---------------------------------------------------------------------------------------------------------------------

/** Valida a assinatura e devolve o objeto { items } ou lança um Error com mensagem curta. */
function verify_(rawBody, now) {
  var secret = PropertiesService.getScriptProperties().getProperty('SHEETS_HMAC_SECRET');
  if (!secret) throw new Error('segredo não configurado');
  if (typeof rawBody !== 'string' || rawBody.length > MAX_BODY_CHARS) throw new Error('corpo inválido');
  var body;
  try { body = JSON.parse(rawBody); } catch (e) { throw new Error('corpo inválido'); }
  if (!body || typeof body.payload !== 'string' || typeof body.sig !== 'string' || typeof body.ts !== 'number')
    throw new Error('corpo inválido');
  if (Math.abs(now - body.ts) > SIGNATURE_WINDOW_MS) throw new Error('assinatura vencida');
  var expected = toHex_(Utilities.computeHmacSha256Signature(body.ts + '.' + body.payload, secret));
  if (!safeEqual_(expected, body.sig)) throw new Error('assinatura inválida');
  var parsed;
  try { parsed = JSON.parse(body.payload); } catch (e) { throw new Error('payload inválido'); }
  if (!parsed || !Array.isArray(parsed.items)) throw new Error('payload inválido');
  if (parsed.items.length > MAX_ITEMS) throw new Error('itens demais no lote');
  return parsed;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validação dos itens
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Valida UM item contra a lista fechada de campos da aba e devolve { key, cells } onde cells[col] é o valor JÁ pronto
 * para gravar ('' = vazio; número; Date; texto literal). Lança Error com mensagem curta.
 */
function validateItem_(tab, data) {
  var cells = {};
  var k;
  for (k in data) {
    if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
    if (FORBIDDEN_FIELD.test(k) || !Object.prototype.hasOwnProperty.call(tab.fields, k)) {
      throw new Error('campo não permitido: ' + String(k).slice(0, 30));
    }
  }
  for (k in tab.fields) {
    if (!Object.prototype.hasOwnProperty.call(tab.fields, k)) continue;
    var spec = tab.fields[k];
    var raw = data[k];
    if (raw === undefined) throw new Error('campo ausente: ' + k);
    if (raw === null) {
      if (!spec.nullable) throw new Error('valor vazio em: ' + k);
      cells[spec.col] = '';
      continue;
    }
    cells[spec.col] = validateValue_(k, spec, raw);
  }
  return cells;
}

function validateValue_(name, spec, raw) {
  var bad = function (why) { return new Error(why + ' em: ' + name); };
  if (spec.type === 'int') {
    if (typeof raw !== 'number' || Math.floor(raw) !== raw || raw < spec.min || raw > spec.max) throw bad('número inválido');
    return raw;
  }
  if (typeof raw !== 'string') throw bad('tipo inválido');
  if (SNOWFLAKE_RUN.test(raw)) throw bad('valor não permitido');
  if (spec.type === 'date') {
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$/.test(raw)) throw bad('data inválida');
    var d = new Date(raw);
    var t = d.getTime();
    if (isNaN(t) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100) throw bad('data inválida');
    return d;
  }
  if (spec.type === 'uid') {
    if (!/^[0-9]{8,12}$/.test(raw)) throw bad('UID inválido');
    return "'" + raw;
  }
  if (spec.type === 'code') {
    if (!/^7DS-C[0-9]{4,9}$/.test(raw)) throw bad('código inválido');
    return raw;
  }
  if (spec.type === 'enum') {
    if (raw.normalize) raw = raw.normalize('NFC');
    if (spec.values.indexOf(raw) < 0) throw bad('valor fora do vocabulário');
    return raw;
  }
  // text
  var s = cleanText_(raw);
  if (s.length > spec.max) throw bad('texto longo demais');
  if (s === '') {
    if (!spec.nullable) throw bad('valor vazio');
    return '';
  }
  return literal_(s);
}

/** Chave da linha: o valor da coluna-chave SEM o apóstrofo de texto. */
function keyOf_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/^'/, '').replace(/^\s+|\s+$/g, '');
}

/** Valor "canônico" para comparar o que está na célula com o que vamos gravar. */
function canon_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (isDate_(v)) return 'D' + Math.floor(v.getTime() / 1000);
  return 'S' + String(v).replace(/^'/, '');
}

// ---------------------------------------------------------------------------------------------------------------------
// Abas
// ---------------------------------------------------------------------------------------------------------------------

/** Confere A1 do Histórico e a linha de cabeçalhos; lança Error (nada é escrito) se a estrutura não for a esperada. */
function validateHeaders_(sheet, tab) {
  var width = tab.headers.length;
  if (sheet.getLastColumn() < width) throw new Error('aba "' + tab.name + '": faltam colunas (esperadas ' + width + ')');
  var row = sheet.getRange(HEADER_ROW, 1, 1, width).getValues()[0];
  for (var i = 0; i < width; i++) {
    if (!headerMatches_(row[i], tab.headers[i]))
      throw new Error('aba "' + tab.name + '": cabeçalho da coluna ' + colLetter_(i + 1) + ' deveria ser "' + tab.headers[i] + '"');
  }
}

/** Corrige SÓ o título errado conhecido do Histórico ("Planilha Divisões..." copiado por engano). */
function fixHistoryTitle_(sheet) {
  var cur = sheet.getRange(1, 1, 1, 1).getValues()[0][0];
  if (cleanText_(cur) === WRONG_HISTORY_TITLE) sheet.getRange(1, 1, 1, 1).setValues([['Planilha Histórico | 7DS E-SPORTS']]);
}

/**
 * Abre a aba para UM envio: valida a estrutura, lê (uma vez) as colunas necessárias e monta os índices em memória.
 * Membros lê A:S; Divisões lê A:H; Histórico só lê a coluna A.
 */
function openTab_(ss, tab) {
  var sheet = ss.getSheetByName(tab.name);
  if (!sheet) throw new Error('aba "' + tab.name + '" não encontrada');
  validateHeaders_(sheet, tab);
  var width = tab.appendOnly ? 1 : tab.headers.length;
  var maxRows = sheet.getMaxRows();
  var limit = tab.lastRow ? Math.min(maxRows, tab.lastRow) : maxRows;
  var readTo = Math.min(sheet.getLastRow(), limit);
  var n = readTo - FIRST_ROW + 1;
  var block = n > 0 ? sheet.getRange(FIRST_ROW, 1, n, width).getValues() : [];
  var st = {
    tab: tab, sheet: sheet, width: width, block: block, index: Object.create(null), dupes: Object.create(null),
    unique: Object.create(null), lastData: HEADER_ROW, ops: [], appends: [], appended: Object.create(null), maxRows: maxRows
  };
  for (var i = 0; i < block.length; i++) {
    var key = keyOf_(block[i][tab.keyCol - 1]);
    if (key === '') continue;
    var row = FIRST_ROW + i;
    st.lastData = row;
    if (st.index[key]) st.dupes[key] = true; else st.index[key] = row;
    if (tab.uniqueCol) {
      var u = keyOf_(block[i][tab.uniqueCol - 1]);
      if (u !== '' && !st.unique[u]) st.unique[u] = key;
    }
  }
  return st;
}

function currentCell_(st, row, col) {
  var r = st.block[row - FIRST_ROW];
  return r ? r[col - 1] : '';
}

/**
 * Cria ou atualiza a linha da chave. Linha existente: para cada grupo de colunas, só grava se ALGUMA célula mudou
 * (e grava o grupo todo, que é só de colunas do espelho). Linha nova: vai para a fila e é gravada em lote no fim.
 * Histórico: chave existente = ignora (só acrescenta).
 */
function upsert_(st, key, cells, res) {
  var tab = st.tab;
  if (st.dupes[key]) throw new Error('ID repetido na aba "' + tab.name + '"');
  var uid = tab.uniqueCol ? keyOf_(cells[tab.uniqueCol]) : '';
  if (uid !== '' && st.unique[uid] !== undefined && st.unique[uid] !== key)
    throw new Error('UID já usado por outra linha da aba "' + tab.name + '"');

  var queued = st.appended[key];
  var line = st.index[key];
  if (line && !queued) {
    if (tab.appendOnly) return; // evento já registrado: reenvio não duplica nem altera
    for (var g = 0; g < tab.groups.length; g++) {
      var from = tab.groups[g][0], to = tab.groups[g][1];
      var changed = false, vals = [];
      for (var c = from; c <= to; c++) {
        var next = Object.prototype.hasOwnProperty.call(cells, c) ? cells[c] : currentCell_(st, line, c);
        if (Object.prototype.hasOwnProperty.call(cells, c) && canon_(next) !== canon_(currentCell_(st, line, c))) changed = true;
        vals.push(next);
      }
      if (!changed) continue;
      st.ops.push({ row: line, col: from, values: vals, res: res });
      var r = st.block[line - FIRST_ROW];
      for (var q = 0; q < vals.length; q++) if (r) r[from - 1 + q] = isDate_(vals[q]) ? vals[q] : String(vals[q]).replace(/^'/, '');
    }
    if (uid !== '') st.unique[uid] = key;
    return;
  }
  if (queued) { // a mesma chave duas vezes no mesmo lote: o último valor vence, na mesma linha nova
    if (tab.appendOnly) return;
    for (var col in cells) if (Object.prototype.hasOwnProperty.call(cells, col)) queued.cells[col] = cells[col];
    queued.res = res;
    if (uid !== '') st.unique[uid] = key;
    return;
  }
  var row = st.lastData + 1 + st.appends.length;
  if (tab.lastRow && row > tab.lastRow) throw new Error('limite de ' + tab.lastRow + ' linhas da aba "' + tab.name + '" atingido');
  var entry = { key: key, row: row, cells: cells, res: res };
  st.appends.push(entry);
  st.appended[key] = entry;
  st.index[key] = row;
  if (uid !== '') st.unique[uid] = key;
}

function failOps_(list, why) {
  for (var i = 0; i < list.length; i++) {
    var r = list[i].res;
    if (r && r.ok) { r.ok = false; r.error = why; }
  }
}

/** Grava as filas da aba: atualizações (uma chamada por grupo alterado) e linhas novas (uma chamada por grupo de colunas). */
function flush_(st) {
  var tab = st.tab, sheet = st.sheet, i;
  for (i = 0; i < st.ops.length; i++) {
    var op = st.ops[i];
    try { sheet.getRange(op.row, op.col, 1, op.values.length).setValues([op.values]); }
    catch (e) { failOps_([op], 'falha ao gravar a planilha'); }
  }
  if (!st.appends.length) return;
  if (tab.appendOnly) st.appends.sort(function (a, b) { return Number(a.key) - Number(b.key); });
  var firstRow = st.lastData + 1;
  var lastRow = firstRow + st.appends.length - 1;
  try {
    if (lastRow > st.maxRows) sheet.insertRowsAfter(st.maxRows, lastRow - st.maxRows);
    for (var g = 0; g < tab.groups.length; g++) {
      var from = tab.groups[g][0], to = tab.groups[g][1];
      var block = [];
      for (i = 0; i < st.appends.length; i++) {
        var line = [];
        for (var c = from; c <= to; c++) line.push(Object.prototype.hasOwnProperty.call(st.appends[i].cells, c) ? st.appends[i].cells[c] : '');
        block.push(line);
      }
      sheet.getRange(firstRow, from, block.length, to - from + 1).setValues(block);
    }
  } catch (e2) {
    failOps_(st.appends, 'falha ao gravar a planilha');
  }
}

/** Divisão apagada no site: a linha FICA (nada se apaga), marcada como inativa e sem integrantes nem líderes. */
function markDivisionRemoved_(st, key, res) {
  var line = st.index[key];
  if (!line) return; // nunca esteve na planilha: nada a fazer
  if (st.dupes[key]) throw new Error('ID repetido na aba "' + st.tab.name + '"');
  var cells = { 4: '', 5: '', 6: 0, 8: 'inativa' };
  var tab = st.tab;
  for (var g = 0; g < tab.groups.length; g++) {
    var from = tab.groups[g][0], to = tab.groups[g][1];
    if (from < 4) continue;
    var vals = [], changed = false;
    for (var c = from; c <= to; c++) {
      var next = Object.prototype.hasOwnProperty.call(cells, c) ? cells[c] : currentCell_(st, line, c);
      if (Object.prototype.hasOwnProperty.call(cells, c) && canon_(next) !== canon_(currentCell_(st, line, c))) changed = true;
      vals.push(next);
    }
    if (changed) st.ops.push({ row: line, col: from, values: vals, res: res });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Processamento do lote
// ---------------------------------------------------------------------------------------------------------------------

function openSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function errText_(e) {
  return String(e && e.message ? e.message : e).slice(0, 140);
}

function process_(items) {
  var ss = openSpreadsheet_();
  var results = [];
  var states = {}; // abas abertas sob demanda (só as que o lote usa)
  var tabErrors = {}; // erro estrutural da aba: todos os itens dela falham, nada é gravado nela

  for (var i = 0; i < items.length; i++) {
    var item = items[i] || {};
    var key = typeof item.key === 'string' ? item.key.slice(0, 60) : '?';
    var res = { key: key, ok: true };
    results.push(res);
    try {
      if (typeof item.key !== 'string' || !item.data || typeof item.data !== 'object' || Array.isArray(item.data))
        throw new Error('item inválido');
      var tabId = Object.prototype.hasOwnProperty.call(KIND_TAB, item.kind) ? KIND_TAB[item.kind] : null;
      if (!tabId) throw new Error('tipo desconhecido');
      var tab = TABS[tabId];
      if (tabErrors[tabId]) throw new Error(tabErrors[tabId]);
      if (!states[tabId]) {
        try {
          states[tabId] = openTab_(ss, tab);
        } catch (e) {
          tabErrors[tabId] = errText_(e);
          throw e;
        }
      }
      var st = states[tabId];
      if (item.kind === 'DIVISION' && item.data.removed === 1 && Object.keys(item.data).length === 2) {
        var rid = item.data.id;
        if (typeof rid !== 'number' || Math.floor(rid) !== rid || rid < 1) throw new Error('divisão inválida');
        if (item.key !== 'div:' + rid) throw new Error('chave não confere com o item');
        markDivisionRemoved_(st, String(rid), res);
        continue;
      }
      var cells = validateItem_(tab, item.data);
      var rowKey = keyOf_(cells[tab.keyCol]);
      var expected = (item.kind === 'ROW' ? 'row:' : item.kind === 'DIVISION' ? 'div:' : 'evt:') + rowKey;
      if (item.key !== expected) throw new Error('chave não confere com o item');
      upsert_(st, rowKey, cells, res);
    } catch (e2) {
      res.ok = false;
      res.error = errText_(e2);
    }
  }
  for (var t in states) if (Object.prototype.hasOwnProperty.call(states, t)) flush_(states[t]);
  if (states.history) {
    try { fixHistoryTitle_(states.history.sheet); } catch (e3) { /* título é cosmético: não derruba o lote */ }
  }
  return results;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '';
    var parsed = verify_(raw, Date.now());
    lock.waitLock(LOCK_WAIT_MS);
    locked = true;
    var results = process_(parsed.items);
    SpreadsheetApp.flush();
    return json_({ ok: true, results: results });
  } catch (err) {
    return json_({ ok: false, error: errText_(err) });
  } finally {
    if (locked) {
      try { lock.releaseLock(); } catch (e2) { /* sem trava para soltar */ }
    }
  }
}

function doGet() {
  return json_({ ok: true });
}
