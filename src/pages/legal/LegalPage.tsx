import { Link } from "react-router";
import { PageHeader } from "@/components/common/PageHeader";
import { Container } from "@/components/layout/Container";
import { DocLinks } from "@/components/layout/DocLinks";
import { LEGAL_UPDATED, type LegalDoc } from "@/content/legal";
import { usePageTitle } from "@/lib/page";

const br = (iso: string) => iso.split("-").reverse().join("/");

/** Página de documento (Privacidade, Termos): título, sumário lateral e seções numeradas, em texto simples e legível. */
export function LegalPage({ doc, path, others }: { doc: LegalDoc; path: string; others?: string }) {
  usePageTitle(doc.title);
  return (
    <Container className="py-8 md:py-12">
      <PageHeader
        kicker={doc.kicker}
        title={doc.title}
        description={
          <>
            <span>{doc.lead}</span>
            <span className="t7-mono mt-3 block text-xs tracking-[0.08em] text-text-3">
              ATUALIZADO EM <time dateTime={LEGAL_UPDATED}>{br(LEGAL_UPDATED)}</time>
            </span>
          </>
        }
      />
      <div className="grid gap-8 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Neste documento" className="lg:sticky lg:top-24 lg:self-start">
          <p className="t7-kicker mb-2">NESTE DOCUMENTO</p>
          <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
            {doc.sections.map((s, i) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="inline-flex min-h-8 items-baseline gap-2 text-sm text-text-2 no-underline hover:text-text"
                >
                  <span aria-hidden="true" className="t7-mono text-[0.6875rem] text-text-3">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <article className="t7-card max-w-[78ch] space-y-8 p-6 md:p-8">
          {doc.sections.map((s, i) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-t`} className="scroll-mt-24 space-y-3">
              <h2 id={`${s.id}-t`} className="t7-h3 flex items-baseline gap-3">
                <span aria-hidden="true" className="t7-mono text-xs tracking-[0.12em] text-red">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {s.title}
              </h2>
              {s.blocks.map((b, j) =>
                "p" in b ? (
                  <p key={j} className="leading-relaxed text-text-2">
                    {b.p}
                  </p>
                ) : (
                  <ul key={j} className="list-disc space-y-1.5 pl-5 leading-relaxed text-text-2 marker:text-red">
                    {b.ul.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ),
              )}
            </section>
          ))}
          {others ? <p className="m-0 border-t border-border pt-6 text-sm text-text-2">{others}</p> : null}
        </article>
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <DocLinks current={path} label="Outros documentos" />
        <Link to="/" className="text-sm text-text-2 underline underline-offset-4 hover:text-text">
          Voltar ao início
        </Link>
      </div>
    </Container>
  );
}
