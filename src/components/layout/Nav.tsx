import { NavLink } from "react-router";
import { ScrambleText, useScramble } from "@/components/fx/ScrambleText";
import { Badge } from "@/components/common/StatusBadge";
import type { NavEntry } from "@/lib/permissions";

const EXACT = new Set(["/", "/painel"]);

function NavItem({ item, badge, noun = "novo" }: { item: NavEntry; badge?: number; noun?: string }) {
  const { shown, start } = useScramble(item.label);
  return (
    <NavLink to={item.to} end={EXACT.has(item.to)} className="t7-nav-link" onMouseEnter={start} onFocus={start}>
      <ScrambleText text={item.label} shown={shown} />
      {badge ? (
        <Badge tone="brand" className="ml-1">
          {badge} {badge === 1 ? noun : `${noun}s`}
        </Badge>
      ) : null}
    </NavLink>
  );
}

/** Menu principal do cabeçalho: itens vindos de `headerNav` (só o que a pessoa pode usar). */
export function Nav({
  items,
  unseen = 0,
  notifications = 0,
}: {
  items: NavEntry[];
  unseen?: number;
  notifications?: number;
}) {
  return (
    <nav aria-label="Principal">
      <ul className="m-0 flex list-none items-center gap-1 p-0">
        {items.map((item) => (
          <li key={item.id}>
            <NavItem
              item={item}
              {...(item.id === "painel"
                ? { badge: unseen }
                : item.id === "gestao"
                  ? { badge: notifications, noun: "aviso" }
                  : {})}
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Enquanto `GET /api/me` carrega: itens cinza sem texto, sem piscar rótulos errados. */
export function NavSkeleton() {
  return (
    <div aria-busy="true" className="flex items-center gap-3" role="status">
      <span className="sr-only">Carregando o menu…</span>
      {[72, 64, 88].map((w) => (
        <span key={w} aria-hidden="true" className="t7-skeleton h-4" style={{ width: w }} />
      ))}
    </div>
  );
}
