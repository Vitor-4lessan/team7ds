import { ExternalLink } from "lucide-react";
import { SOCIAL_LINKS } from "@/content/clan";
import { DocLinks } from "./DocLinks";
import { Wordmark } from "./Wordmark";

/** Rodapé compacto: marca + lema, redes (só TikTok e Instagram) e direitos, numa faixa baixa. Nunca mostra Discord nem WhatsApp. */
export function Footer() {
  return (
    <footer className="relative z-[1] border-t border-border bg-surface">
      <div className="container-page flex flex-col gap-1 py-3 md:flex-row md:items-center md:justify-between md:gap-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Wordmark size="footer" />
          <p className="t7-kicker m-0 text-[11px]">Disciplina · Organização · Evolução</p>
        </div>
        <DocLinks className="md:shrink-0" />
        <nav aria-label="Redes sociais" className="md:shrink-0">
          <ul className="m-0 flex list-none flex-wrap gap-x-5 p-0">
            {SOCIAL_LINKS.map((s) => (
              <li key={s.id}>
                <a
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-1.5 text-sm text-text-2 no-underline hover:text-text md:min-h-8"
                >
                  {s.name}
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">(abre em nova aba)</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p className="m-0 pb-1 text-xs text-text-2 md:pb-0 md:text-right">
          © {new Date().getFullYear()} 7DS E-SPORTS — Todos os direitos reservados.
        </p>
      </div>
    </footer>
  );
}
