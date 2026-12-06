import { Link } from "react-router";

/** Páginas institucionais, na ordem em que aparecem no rodapé e no fim de cada documento. */
export const DOC_LINKS: ReadonlyArray<{ to: string; label: string }> = [
  { to: "/privacidade", label: "Privacidade" },
  { to: "/termos", label: "Termos de uso" },
  { to: "/contato", label: "Contato" },
];

/** Lista de links dos documentos (rodapé e fim das páginas). `current` omite o link da própria página. */
export function DocLinks({
  current,
  label = "Documentos do site",
  className,
}: {
  current?: string;
  label?: string;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={className}>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 p-0">
        {DOC_LINKS.filter((l) => l.to !== current).map((l) => (
          <li key={l.to}>
            <Link
              to={l.to}
              className="inline-flex min-h-10 items-center whitespace-nowrap text-sm text-text-2 no-underline hover:text-text md:min-h-8"
            >
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
