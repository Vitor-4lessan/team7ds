import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { useMediaQuery } from "@/lib/media";
import { EmptyState, ErrorState, LoadingState } from "./states";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Coluna do nome/identificação: é o link da linha. */
  primary?: boolean;
  className?: string;
}

interface Props<T> {
  /** Nome acessível da tabela. */
  caption: string;
  columns: Column<T>[];
  rows: T[];
  getKey: (row: T) => string | number;
  rowHref?: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}

/** Tabela a partir de 900 px; abaixo disso, lista de cartões com a mesma informação. Carregar mais por cursor, sem rolagem infinita. */
export function DataTable<T>({
  caption,
  columns,
  rows,
  getKey,
  rowHref,
  loading,
  error,
  onRetry,
  empty,
  hasMore,
  loadingMore,
  onLoadMore,
}: Props<T>) {
  const wide = useMediaQuery("(min-width: 900px)");
  const root = useRef<HTMLDivElement>(null);
  const before = useRef<number | null>(null);

  // Depois de "Carregar mais", o foco vai ao primeiro item novo.
  useEffect(() => {
    if (before.current !== null && !loadingMore && rows.length > before.current) {
      root.current
        ?.querySelector<HTMLElement>(`[data-row="${before.current}"] a, [data-row="${before.current}"]`)
        ?.focus();
      before.current = null;
    }
  }, [rows.length, loadingMore]);

  if (error && rows.length === 0) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading) return <LoadingState rows={6} label="Carregando a lista…" rowClassName="h-14" />;
  if (rows.length === 0) return <>{empty ?? <EmptyState title="Nenhum registro encontrado." />}</>;

  const primary = columns.find((c) => c.primary) ?? columns[0];
  const link = (row: T, content: ReactNode) =>
    rowHref ? (
      <Link to={rowHref(row)} className="t7-rowlink font-semibold text-text no-underline hover:text-red">
        {content}
      </Link>
    ) : (
      content
    );

  return (
    <div ref={root}>
      {wide ? (
        // Tabela larga (Membros tem 2.400 px de colunas) rola DENTRO da própria região, sem empurrar a página para o lado nem
        // cortar colunas. A região é focável por teclado e tem nome, para quem navega sem mouse poder rolar.
        <div className="t7-table-scroll" role="region" aria-label={caption} tabIndex={0}>
          <table className="t7-table">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={c.className}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={getKey(row)} data-row={i} tabIndex={-1}>
                  {columns.map((c) => (
                    <td key={c.key} className={c.className}>
                      {c === primary ? link(row, c.cell(row)) : c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-3" aria-label={caption}>
          {rows.map((row, i) => (
            <li key={getKey(row)} data-row={i} tabIndex={-1} className={cn("t7-card", rowHref && "t7-lock")}>
              <dl className="space-y-2">
                {columns.map((c) => (
                  <div key={c.key} className="flex items-baseline justify-between gap-4">
                    <dt className="t7-kicker shrink-0">{c.header}</dt>
                    <dd className={cn("min-w-0 text-right", c.className)}>
                      {c === primary ? link(row, c.cell(row)) : c.cell(row)}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
      <p className="sr-only" role="status">
        {rows.length} {rows.length === 1 ? "item carregado" : "itens carregados"}.
      </p>
      {hasMore ? (
        <div className="mt-4 flex justify-center">
          <Button
            variant="ghost"
            loading={loadingMore}
            loadingText="Carregando…"
            onClick={() => {
              before.current = rows.length;
              onLoadMore?.();
            }}
          >
            Carregar mais
          </Button>
        </div>
      ) : (
        <p className="t7-hud mt-4 text-center">Fim da lista</p>
      )}
    </div>
  );
}
