import { useEffect } from "react";
import { useNavigate } from "react-router";
import { setSessionLostHandler } from "@/lib/api";
import { keys, queryClient } from "@/lib/query";
import { AppFrame } from "./AppFrame";

/** Sessão perdida (`401` fora do login e de `GET /api/me`): limpa o cache e volta ao login, com aviso. */
export function App() {
  const navigate = useNavigate();
  useEffect(() => {
    setSessionLostHandler(() => {
      const here = window.location.pathname + window.location.search;
      if (window.location.pathname.startsWith("/login")) return;
      queryClient.clear();
      queryClient.setQueryData(keys.me, null);
      navigate(`/login?from=${encodeURIComponent(here)}&expired=1`, { replace: true });
    });
    return () => setSessionLostHandler(null);
  }, [navigate]);
  return <AppFrame />;
}
