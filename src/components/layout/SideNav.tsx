import {
  Activity,
  History,
  Inbox,
  Bell,
  Gavel,
  KeyRound,
  Layers,
  LayoutDashboard,
  Plug,
  Settings,
  Target,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import { NavLink } from "react-router";
import type { SideNavGroup } from "@/lib/permissions";

const ICONS: Record<string, LucideIcon> = {
  painel: LayoutDashboard,
  perfil: User,
  resumo: Activity,
  inscricoes: Inbox,
  avaliacoes: Target,
  historico: History,
  membros: Users,
  divisoes: Layers,
  configuracoes: Settings,
  integracoes: Plug,
  notificacoes: Bell,
  banimentos: Gavel,
  permissoes: KeyRound,
};

/** Menu das áreas da equipe: Gestão (por direito) e, só para o Fundador, as telas exclusivas. Itens sem permissão nem existem. */
export function SideNav({
  groups,
  onNavigate,
  label = "Área da equipe",
}: {
  groups: SideNavGroup[];
  onNavigate?: () => void;
  label?: string;
}) {
  return (
    <nav aria-label={label}>
      {groups.map((g) => (
        <div key={g.id}>
          <p className="t7-side-title">{g.title}</p>
          <ul className="m-0 list-none p-0">
            {g.items.map((item) => {
              const Icon = ICONS[item.id] ?? LayoutDashboard;
              return (
                <li key={item.id}>
                  <NavLink
                    to={item.to}
                    end={item.to === "/painel" || item.to === "/gestao"}
                    className="t7-side-link"
                    onClick={onNavigate}
                  >
                    <Icon aria-hidden="true" className="size-5 flex-none" />
                    {item.label}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
