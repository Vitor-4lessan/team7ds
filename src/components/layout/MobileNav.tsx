import { LogOut, Menu } from "lucide-react";
import { useState } from "react";
import { NavLink } from "react-router";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/cn";
import type { NavEntry, SideNavGroup } from "@/lib/permissions";
import { SideNav } from "./SideNav";
import { Wordmark } from "./Wordmark";

/**
 * Gaveta lateral (320 px): foco preso, Esc e toque fora fecham, o foco volta ao botão.
 * Mostra os itens do cabeçalho (menos "Gestão", que vira o grupo logo abaixo), os grupos Gestão/Fundador e o "Sair".
 */
export function MobileNav({
  items,
  groups,
  signedIn,
  onLogout,
  loggingOut,
  className,
}: {
  items: NavEntry[];
  groups: SideNavGroup[];
  signedIn: boolean;
  onLogout: () => void;
  loggingOut: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const main = items.filter((i) => !(i.id === "gestao" && groups.some((g) => g.id === "staff")));
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("gap-2", className)}>
          <Menu aria-hidden="true" className="size-5" />
          Menu
        </Button>
      </SheetTrigger>
      <SheetContent side="left">
        <SheetTitle className="mb-1">
          <Wordmark size="footer" />
        </SheetTitle>
        <SheetDescription className="sr-only">Navegação do site</SheetDescription>
        <nav aria-label="Menu" className="mt-4">
          <ul className="m-0 list-none p-0">
            {main.map((item) => (
              <li key={item.id}>
                <NavLink
                  to={item.to}
                  end={item.to === "/" || item.to === "/painel"}
                  className="t7-side-link"
                  onClick={close}
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {groups.length > 0 ? <SideNav groups={groups} onNavigate={close} label="Gestão" /> : null}
        {signedIn ? (
          <div className="mt-4 border-t border-border pt-4">
            <button type="button" className="t7-side-link" disabled={loggingOut} onClick={onLogout}>
              <LogOut aria-hidden="true" className="size-5 flex-none" />
              {loggingOut ? "Saindo…" : "Sair"}
            </button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
