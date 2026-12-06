import type { ReactNode } from "react";

/** Cartão de situação do painel: rótulo em mono + conteúdo (StatusBadge com ícone e texto). Não é interativo. */
export function StatCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="t7-card">
      <p className="t7-kicker">{label}</p>
      <div className="mt-3 font-display text-xl font-semibold">{children}</div>
    </div>
  );
}
