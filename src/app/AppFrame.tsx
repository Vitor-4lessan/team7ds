import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { HudBackdrop } from "@/components/fx/HudBackdrop";
import { ScreenOverlay } from "@/components/fx/ScreenOverlay";
import { AppShell } from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { useLogout, useMe } from "@/features/account/hooks";
import { headerNav, sideNav } from "@/lib/permissions";
import { useReducedMotion } from "@/lib/media";
import { useSeo } from "@/lib/seo";
import { installSmoothWheel } from "@/lib/smoothScroll";
import { AppRoutes } from "./routes";
import { RouteTransition } from "./RouteTransition";

// Canvas do fundo e cursor tático entram depois do primeiro conteúdo.
const BackgroundFx = lazy(() => import("@/components/fx/BackgroundFx"));
const TacticalCursor = lazy(() => import("@/components/fx/TacticalCursor"));

function useAfterFirstPaint(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (h: number) => void;
    };
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(() => setReady(true), { timeout: 1200 });
      return () => w.cancelIdleCallback?.(h);
    }
    const t = setTimeout(() => setReady(true), 300);
    return () => clearTimeout(t);
  }, []);
  return ready;
}

/** Camadas de efeito + estrutura da página + rotas. É aqui (e só aqui) que o menu é montado a partir de `me.permissions`. */
export function AppFrame() {
  const { me, isPending } = useMe();
  const { logout, loggingOut } = useLogout();
  const { pathname } = useLocation();
  const fx = useAfterFirstPaint();
  const staffArea = pathname.startsWith("/gestao");
  useSeo();

  // Roda do mouse com inércia (só mouse e sem movimento reduzido; listas roláveis e diálogos ficam nativos).
  const reduced = useReducedMotion();
  useEffect(() => installSmoothWheel(), [reduced]);

  return (
    <>
      <HudBackdrop />
      {fx ? (
        <Suspense fallback={null}>
          <BackgroundFx staff={staffArea} />
          <TacticalCursor />
        </Suspense>
      ) : null}
      <ScreenOverlay />
      <AppShell
        loading={isPending}
        signedIn={!!me}
        items={headerNav(me ?? null)}
        groups={sideNav(me ?? null)}
        unseen={me?.unseenNotices ?? 0}
        notifications={me?.notificationsUnread ?? 0}
        onLogout={logout}
        loggingOut={loggingOut}
      >
        <RouteTransition>
          <AppRoutes />
        </RouteTransition>
      </AppShell>
      <Toaster />
    </>
  );
}
