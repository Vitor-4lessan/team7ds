import { ExternalLink } from "lucide-react";
import { Link } from "react-router";
import { PageHeader } from "@/components/common/PageHeader";
import { Container } from "@/components/layout/Container";
import { DocLinks } from "@/components/layout/DocLinks";
import { FOUNDER, SOCIAL_LINKS } from "@/content/clan";
import { usePageTitle } from "@/lib/page";

export default function ContactPage() {
  usePageTitle("Contato");
  return (
    <Container className="py-8 md:py-12">
      <PageHeader
        kicker="CONTATO"
        title="Fale com a equipe"
        description="Dúvidas sobre o recrutamento, o seu cadastro ou os seus dados: fale com a equipe pelas redes do clã ou direto com o fundador."
      />
      <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
        {SOCIAL_LINKS.map((s) => (
          <li key={s.id}>
            <a
              href={s.href}
              target="_blank"
              rel="noopener noreferrer"
              className="t7-card t7-lock block h-full no-underline hover:border-red"
            >
              <span className="t7-kicker">{s.name.toUpperCase()}</span>
              <span className="t7-h3 mt-2 flex items-center gap-2 text-text">
                {s.handle}
                <ExternalLink aria-hidden="true" className="size-4 text-text-3" />
                <span className="sr-only">(abre em nova aba)</span>
              </span>
              <span className="mt-1 block text-sm text-text-2">{s.note}</span>
            </a>
          </li>
        ))}
      </ul>

      <section aria-labelledby="ct-fundador" className="mt-8">
        <h2 id="ct-fundador" className="t7-kicker mb-3">
          FUNDADOR E DESENVOLVEDOR
        </h2>
        <a
          href={FOUNDER.href}
          target="_blank"
          rel="noopener noreferrer"
          className="t7-card t7-lock block no-underline hover:border-red"
        >
          <span className="t7-kicker">{FOUNDER.roles.toUpperCase()}</span>
          <span className="t7-h3 mt-2 flex flex-wrap items-center gap-x-2 text-text">
            {FOUNDER.name}
            <span className="font-normal text-text-2">{FOUNDER.handle}</span>
            <ExternalLink aria-hidden="true" className="size-4 text-text-3" />
            <span className="sr-only">no Instagram (abre em nova aba)</span>
          </span>
          <span className="mt-1 block text-sm text-text-2">
            Fale direto comigo sobre o clã, o site ou o seu cadastro.
          </span>
        </a>
      </section>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <section aria-labelledby="ct-dados" className="t7-card space-y-2">
          <h2 id="ct-dados" className="t7-h3">
            Pedidos sobre seus dados
          </h2>
          <p className="leading-relaxed text-text-2">
            Para corrigir ou excluir dados, ou tirar dúvidas de privacidade, envie uma mensagem direta numa das redes
            acima ou ao fundador com o seu nick e o UID do Blood Strike. Mais detalhes na{" "}
            <Link to="/privacidade" className="text-red underline underline-offset-4">
              Política de Privacidade
            </Link>
            .
          </p>
        </section>
        <section aria-labelledby="ct-entrar" className="t7-card space-y-2">
          <h2 id="ct-entrar" className="t7-h3">
            Quer entrar no clã?
          </h2>
          <p className="leading-relaxed text-text-2">
            Os grupos do Discord e do WhatsApp são liberados depois da aprovação e do teste. Veja a seção “Como entrar”
            na{" "}
            <Link to="/" className="text-red underline underline-offset-4">
              página inicial
            </Link>
            .
          </p>
        </section>
      </div>

      <div className="mt-8">
        <DocLinks current="/contato" label="Outros documentos" />
      </div>
    </Container>
  );
}
