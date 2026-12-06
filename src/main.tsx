import "@/lib/zodConfig"; // primeiro: desliga o eval do Zod antes de qualquer esquema (CSP sem unsafe-eval)
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "@/app/App";
import { queryClient } from "@/lib/query";
import { initTheme } from "@/lib/theme";
import "@/styles/globals.css";

initTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
