// Gera e2e-results/RELATORIO.md a partir do JSON do Playwright: uma tabela (passou/falhou) e os detalhes de cada falha,
// inclusive o que o "detetive" achou no console, na CSP e no HTTP.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Códigos de cor do terminal (ESC + "[...m"), montados sem caractere de controle literal no código.
const ANSI = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "e2e-results");
const file = path.join(OUT, "results.json");
if (!existsSync(file)) {
  writeFileSync(
    path.join(OUT, "RELATORIO.md"),
    "# Relatório do teste automático\n\nO teste não chegou a rodar (veja `servidor.log`).\n",
  );
  process.exit(0);
}
const data = JSON.parse(readFileSync(file, "utf8"));
const rows = [];
const walk = (suite, fileName) => {
  const f = suite.file ?? fileName;
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const last = t.results?.[t.results.length - 1] ?? {};
      rows.push({
        file: f,
        title: spec.title,
        status: last.status ?? t.status ?? "unknown",
        ms: last.duration ?? 0,
        error: (last.errors ?? (last.error ? [last.error] : []))
          .map((e) => (e.message ?? "").replace(ANSI, ""))
          .join("\n"),
        attachments: last.attachments ?? [],
      });
    }
  }
  for (const s of suite.suites ?? []) walk(s, f);
};
for (const s of data.suites ?? []) walk(s, s.file);

const icon = (s) => (s === "passed" ? "\u2705" : s === "skipped" ? "\u23ED\uFE0F" : "\u274C");
const ok = rows.filter((r) => r.status === "passed").length;
const bad = rows.filter((r) => r.status !== "passed" && r.status !== "skipped");
const lines = [];
lines.push("# Relatório do teste automático (debug) — TEAM7DS", "");
lines.push(
  `Gerado em ${new Date().toLocaleString("pt-BR")} · **${ok} de ${rows.length} passaram** · ${bad.length} com problema · ${rows.length - ok - bad.length} pulados`,
  "",
);
lines.push("| | Arquivo | Teste | Tempo |", "|---|---|---|---|");
for (const r of rows)
  lines.push(
    `| ${icon(r.status)} | ${path.basename(r.file ?? "")} | ${r.title.replace(/\|/g, "\\|")} | ${(r.ms / 1000).toFixed(1)} s |`,
  );
if (bad.length) {
  lines.push("", "## O que falhou", "");
  for (const r of bad) {
    lines.push(`### ${r.title}`, "", `Arquivo: \`${path.basename(r.file ?? "")}\` · resultado: **${r.status}**`, "");
    if (r.error) lines.push("```", r.error.slice(0, 1800), "```", "");
    for (const a of r.attachments) {
      if (a.name === "achados-do-detetive.json" && a.path && existsSync(a.path)) {
        lines.push(
          "**O detetive encontrou (console / CSP / HTTP):**",
          "",
          "```json",
          readFileSync(a.path, "utf8").slice(0, 2500),
          "```",
          "",
        );
      } else if (a.name === "contraste.json" && a.path && existsSync(a.path)) {
        lines.push(
          "**Contraste insuficiente:**",
          "",
          "```json",
          readFileSync(a.path, "utf8").slice(0, 2500),
          "```",
          "",
        );
      } else if (a.path) lines.push(`Anexo: \`${path.relative(ROOT, a.path)}\``);
    }
    lines.push("");
  }
}
lines.push(
  "",
  "---",
  "Fotos, vídeos e traços das falhas ficam em `e2e-results/artefatos`; o relatório navegável abre com `npx playwright show-report e2e-results/relatorio`.",
);
writeFileSync(path.join(OUT, "RELATORIO.md"), lines.join("\n"));
const skipped = rows.length - ok - bad.length;
console.log(
  `\n${ok}/${rows.length} passaram.${bad.length ? ` ${bad.length} com problema → e2e-results/RELATORIO.md` : " Tudo certo."}`,
);
// Resumo curto direto no terminal: o título de cada falha e a primeira linha do erro (o detalhe completo fica no RELATORIO.md).
for (const r of bad) {
  const first = r.error.split("\n").find((l) => l.trim()) ?? "(sem mensagem: veja o RELATORIO.md)";
  console.log(`  \u2718 [${path.basename(r.file ?? "")}] ${r.title}\n      ${first.slice(0, 220)}`);
}
if (skipped > 0)
  console.log(
    `\n${skipped} teste(s) pulado(s): nas sequências em ordem (01-roteiro e 02-extras), uma falha faz o Playwright pular os passos seguintes. Corrija a PRIMEIRA falha de cada arquivo e rode de novo.`,
  );
