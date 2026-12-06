/**
 * Montador mínimo de SQL parametrizado para os lotes atômicos (D1.batch).
 * Todo valor vira parâmetro `?`; fragmentos aninhados são inseridos como texto.
 */
export class Frag {
  constructor(
    readonly text: string,
    readonly params: unknown[],
  ) {}
}

type Value = string | number | boolean | null | Frag;

function norm(v: unknown): string | number | null {
  if (v === null) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number" || typeof v === "string") return v;
  throw new Error("Valor SQL inválido");
}

export function sqlf(strings: TemplateStringsArray, ...values: Value[]): Frag {
  let text = strings[0] ?? "";
  const params: unknown[] = [];
  values.forEach((v, i) => {
    if (v instanceof Frag) {
      text += v.text;
      params.push(...v.params);
    } else {
      text += "?";
      params.push(norm(v));
    }
    text += strings[i + 1] ?? "";
  });
  return new Frag(text, params);
}

/** Lista para `IN (...)`: `(?, ?, ?)`. */
export function inList(values: Array<string | number>): Frag {
  if (values.length === 0) return new Frag("(NULL)", []);
  return new Frag(
    `(${values.map(() => "?").join(", ")})`,
    values.map((v) => norm(v)),
  );
}

export const EMPTY = new Frag("", []);
