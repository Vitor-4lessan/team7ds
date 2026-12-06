import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { SideNav } from "./SideNav";
import type { NavEntry, SideNavGroup } from "@/lib/permissions";

export interface ShellProps {
  loading: boolean;
  signedIn: boolean;
  items: NavEntry[];
  groups: SideNavGroup[];
  unseen: number;
  /** Notificações da equipe ainda não lidas (selo no item Gestão). */
  notifications?: number;
  onLogout: () => void;
  loggingOut: boolean;
  children: ReactNode;
}

const isStaffArea = (p: string) => p.startsWith("/gestao");

/** Ao trocar de rota: rola ao topo, leva o foco ao `h1` e anuncia a página (sem link de "pular" — decisão do dono). */
function useRouteFocus(): string {
  const { pathname } = useLocation();
  const first = useRef(true);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    const t = setTimeout(() => {
      const target = document.querySelector<HTMLElement>("main h1") ?? document.getElementById("conteudo");
      target?.focus({ preventScroll: true });
      setAnnounce(`Página: ${document.title.replace(/ — 7DS E-SPORTS$/, "")}`);
    }, 260);
    return () => clearTimeout(t);
  }, [pathname]);
  return announce;
}

/** Estrutura de toda página: cabeçalho, (menu lateral nas áreas da equipe), `main#conteudo` e rodapé. */
export function AppShell({ children, groups, ...header }: ShellProps) {
  const { pathname } = useLocation();
  const announce = useRouteFocus();
  const staffArea = isStaffArea(pathname) && header.signedIn;
  return (
    <div className="relative flex min-h-dvh flex-col">
      <Header {...header} groups={groups} staffArea={staffArea} />
      {staffArea ? (
        <div className="container-app relative z-[1] flex flex-1 gap-8 py-8">
          <aside className="hidden w-64 shrink-0 lg:block">
            <div className="sticky top-20">
              <SideNav groups={groups} />
            </div>
          </aside>
          <main id="conteudo" tabIndex={-1} className="min-w-0 flex-1">
            {children}
          </main>
        </div>
      ) : (
        <main id="conteudo" tabIndex={-1} className="relative z-[1] flex-1">
          {children}
        </main>
      )}
      <Footer />
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
