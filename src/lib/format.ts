const TZ = "America/Sao_Paulo";

const dateTimeFmt = new Intl.DateTimeFormat("pt-BR", {
  timeZone: TZ,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateFmt = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" });

function parts(fmt: Intl.DateTimeFormat, iso: string): Record<string, string> | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
}

/** `dd/mm/aaaa hh:mm`, fuso de Brasília. */
export function formatDateTime(iso: string | null | undefined): string {
  const p = iso ? parts(dateTimeFmt, iso) : null;
  return p ? `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}` : "—";
}

/** `dd/mm/aaaa`, fuso de Brasília. */
export function formatDate(iso: string | null | undefined): string {
  const p = iso ? parts(dateFmt, iso) : null;
  return p ? `${p.day}/${p.month}/${p.year}` : "—";
}

/** Telefone brasileiro a partir de dígitos: (11) 91234-5678, com +55 quando vier com o país. */
export function formatPhone(value: string | null | undefined): string {
  const d = (value ?? "").replace(/\D/g, "");
  if (!d) return "—";
  const national = d.length >= 12 && d.startsWith("55") ? d.slice(2) : null;
  const n = national ?? d;
  const pretty =
    n.length === 11
      ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`
      : n.length === 10
        ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`
        : null;
  if (!pretty) return `+${d}`;
  return national ? `+55 ${pretty}` : pretty;
}
