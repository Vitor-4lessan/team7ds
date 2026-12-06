import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { NavEntry, SideNavGroup } from "@/lib/permissions";
import { MobileNav } from "./MobileNav";
import { Nav, NavSkeleton } from "./Nav";
import { ThemeSwitch } from "./ThemeSwitch";
import { Wordmark } from "./Wordmark";

interface Props {
  /** `undefined` enquanto `GET /api/me` carrega. */
  loading: boolean;
  signedIn: boolean;
  items: NavEntry[];
  groups: SideNavGroup[];
  unseen: number;
  notifications?: number;
  /** Áreas da equipe têm menu lateral a partir de 1024 px; antes disso o botão "Menu" abre a gaveta. */
  staffArea: boolean;
  onLogout: () => void;
  loggingOut: boolean;
}

/** Barra fixa de 56 px: marca, menu principal (≥ 768 px; nas áreas da equipe ≥ 1024 px, onde há o menu lateral — em 768 px cabia só com 118 px cortados), tema e Sair. No celular, só marca, tema e "Menu". */
export function Header({
  loading,
  signedIn,
  items,
  groups,
  unseen,
  notifications = 0,
  staffArea,
  onLogout,
  loggingOut,
}: Props) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  // Menu completo no cabeçalho: ≥ 1024 px para quem está logado (o Nav + "Sair" não cabem em 768 px) e na equipe; ≥ 768 px para o visitante.
  const wideNav = staffArea || signedIn;
  return (
    <header className="t7-header" data-scrolled={scrolled}>
      <div className="container-app flex h-14 items-center justify-between gap-4">
        <Link to="/" className="inline-flex items-center no-underline" aria-label="7DS E-SPORTS — início">
          <Wordmark size="header" />
        </Link>
        <div className="flex items-center gap-2">
          <div className={cn("hidden", wideNav ? "lg:block" : "md:block")}>
            {loading ? <NavSkeleton /> : <Nav items={items} unseen={unseen} notifications={notifications} />}
          </div>
          <ThemeSwitch />
          {signedIn ? (
            <Button
              variant="ghost"
              size="sm"
              className={cn("hidden gap-2", wideNav ? "lg:inline-flex" : "md:inline-flex")}
              onClick={onLogout}
              loading={loggingOut}
              loadingText="Saindo…"
            >
              <LogOut aria-hidden="true" className="size-4" />
              Sair
            </Button>
          ) : null}
          <MobileNav
            items={items}
            groups={groups}
            signedIn={signedIn}
            onLogout={onLogout}
            loggingOut={loggingOut}
            className={cn(wideNav ? "lg:hidden" : "md:hidden")}
          />
        </div>
      </div>
    </header>
  );
}
