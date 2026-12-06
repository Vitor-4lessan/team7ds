// Declarações mínimas do que os testes em Node usam (o tsconfig do Worker não carrega @types/node, para não
// misturar globais do Node com os do runtime do Workers).
declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(file?: string);
    exec(sql: string): void;
    prepare(sql: string): {
      columns(): unknown[];
      all(...p: unknown[]): unknown[];
      get(...p: unknown[]): unknown;
      run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    };
    close(): void;
  }
}
declare module "node:fs" {
  export function readdirSync(p: string): string[];
  export function readFileSync(p: string, enc: string): string;
}
declare module "node:path" {
  const path: { resolve(...p: string[]): string; join(...p: string[]): string };
  export default path;
}
interface ImportMeta {
  dirname: string;
}
