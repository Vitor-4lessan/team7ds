import { ArrowDown, ExternalLink, RefreshCw } from "lucide-react";
import { Link } from "react-router";
import { Alert } from "@/components/common/Alert";
import { RecruitmentPill } from "@/components/common/RecruitmentPill";
import { Reveal } from "@/components/common/Reveal";
import { ScrollLink } from "@/components/common/ScrollLink";
import { HudCaption } from "@/components/hud/HudCaption";
import { CornerBrackets } from "@/components/hud/CornerBrackets";
import { RuleCard } from "@/components/hud/RuleCard";
import { ScrollRail } from "@/components/hud/ScrollRail";
import { Container } from "@/components/layout/Container";
import { Wordmark } from "@/components/layout/Wordmark";
import { Button, buttonVariants } from "@/components/ui/button";
import { CLAN, INTRO, NO_GUARANTEE, RULES, SOCIAL_LINKS } from "@/content/clan";
import { useMe, usePublicStatus } from "@/features/account/hooks";
import { Steps } from "@/features/account/Steps";
import { EnterButton } from "@/features/account/EnterButton";
import { usePageTitle } from "@/lib/page";

const rise = (i: number) => ({ "--i": i }) as React.CSSProperties;

function SectionHead({ n, title, id, compact = false }: { n: string; title: string; id: string; compact?: boolean }) {
  return (
    <div className={compact ? "mb-4" : "mb-8"}>
      <p className="t7-kicker mb-2">{`// ${n}`}</p>
      <h2 id={id} tabIndex={-1} data-focus-target="" className="t7-h2 t7-bar">
        {title}
      </h2>
    </div>
  );
}

/** Botões do herói: "ENTRE AGORA" imediatamente à esquerda de "VER REGRAS"; o primeiro muda conforme o recrutamento e a sessão (D09). */
function HeroActions() {
  const { me } = useMe();
  const status = usePublicStatus(!me);
  const rules = (
    <ScrollLink to="regras" variant="ghost" arrow={false}>
      VER REGRAS
    </ScrollLink>
  );
  let first: React.ReactNode;
  if (me) {
    first = (
      <Link to="/painel" className={buttonVariants({ variant: "primary" })}>
        MEU PROCESSO
      </Link>
    );
  } else if (status.state === "loading") {
    first = (
      <Button disabled aria-busy="true">
        Verificando…
      </Button>
    );
  } else if (status.state === "open") {
    first = (
      <Link to="/recrutamento" className={buttonVariants({ variant: "primary" })}>
        ENTRE AGORA
      </Link>
    );
  } else if (status.state === "closed") {
    first = <Alert tone="neutral">Recrutamento fechado no momento.</Alert>;
  } else {
    first = (
      <>
        <Alert tone="neutral">Não foi possível verificar o recrutamento agora.</Alert>
        <Button variant="ghost" onClick={() => void status.refetch()}>
          <RefreshCw aria-hidden="true" className="size-4" />
          Tentar de novo
        </Button>
      </>
    );
  }
  return (
    <div className="flex w-full max-w-md flex-col items-stretch gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:justify-center">
      {first}
      {rules}
    </div>
  );
}

export default function HomePage() {
  usePageTitle("Clã brasileiro de Blood Strike");
  const { me } = useMe();
  const status = usePublicStatus(!me);
  const online = status.state === "open" || status.state === "closed";

  return (
    <>
      <section id="inicio" aria-labelledby="hero-titulo" className="t7-hero t7-section-anchor">
        <ScrollRail />
        <span
          aria-hidden="true"
          className="t7-hud-corner top-4 left-4 hidden size-6 border-t-2 border-l-2 border-red sm:block"
        />
        <span
          aria-hidden="true"
          className="t7-hud-corner right-4 bottom-4 hidden size-6 border-r-2 border-b-2 border-red sm:block"
        />
        <p className="t7-hud-corner t7-mono top-4 right-4 text-xs tracking-[0.12em]">
          {status.state === "loading" && !me ? (
            <span aria-hidden="true" className="t7-skeleton inline-block h-3 w-24 align-middle" />
          ) : online || me ? (
            <span className="text-ok">● ONLINE</span>
          ) : (
            <span className="text-text-3">○ INDISPONÍVEL</span>
          )}
        </p>
        <HudCaption className="t7-hud-corner bottom-4 left-4 hidden sm:block">
          CLÃ {CLAN.clanId}
          <br />
          BLOOD STRIKE · BR
        </HudCaption>
        <p
          aria-hidden="true"
          className="t7-hud-corner t7-mono bottom-4 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-1 text-xs tracking-[0.2em] text-text-3 sm:flex"
        >
          SCROLL
          <ArrowDown className="t7-cue size-4" />
        </p>

        <div className="container-page relative z-[1] flex flex-col items-center gap-4 sm:gap-6">
          <p className="t7-rise t7-mono text-xs tracking-[0.2em] text-red sm:text-sm" style={rise(0)}>
            {CLAN.kicker}
          </p>
          <h1 id="hero-titulo" tabIndex={-1} data-focus-target="" className="t7-rise m-0" style={rise(1)}>
            <Wordmark size="hero" glitch />
          </h1>
          <p className="t7-rise max-w-[56ch] text-base text-text-2 italic sm:text-lg" style={rise(2)}>
            {CLAN.motto}
          </p>
          <p className="t7-rise max-w-[56ch] text-sm text-text-2 sm:text-base" style={rise(3)}>
            {INTRO}
          </p>
          <ul
            className="t7-rise t7-mono m-0 flex list-none flex-row flex-wrap items-center justify-center gap-x-3 gap-y-1 p-0 text-[0.6875rem] text-text-2 sm:text-xs"
            style={rise(4)}
          >
            <li>ID do clã {CLAN.clanId}</li>
            <li aria-hidden="true">·</li>
            <li>Tag {CLAN.tag}</li>
            <li aria-hidden="true">·</li>
            <li>Jogo {CLAN.game}</li>
          </ul>
          <div className="t7-rise flex w-full justify-center" style={rise(5)}>
            <HeroActions />
          </div>
        </div>
      </section>

      <section id="regras" aria-labelledby="regras-titulo" className="t7-section t7-section-fit t7-section-anchor">
        <Container>
          <SectionHead n="01" title="REGRAS DO CLÃ" id="regras-titulo" compact />
          <p className="mb-4 text-text-2 max-sm:sr-only">Dez regras valem em todos os ambientes do clã.</p>
          <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:gap-3 lg:grid-cols-5">
            {RULES.map((r, i) => (
              <li key={r.n}>
                <Reveal index={i % 5} className="h-full">
                  <RuleCard n={r.n} title={r.title} text={r.text} />
                </Reveal>
              </li>
            ))}
          </ul>
          <div className="mt-4 sm:mt-6">
            <ScrollLink to="como-entrar">COMO ENTRAR</ScrollLink>
          </div>
        </Container>
      </section>

      <section id="como-entrar" aria-labelledby="entrar-titulo" className="t7-section t7-section-anchor">
        <Container>
          <SectionHead n="02" title="COMO ENTRAR" id="entrar-titulo" />
          <div className="space-y-6">
            <RecruitmentPill
              state={me ? "open" : status.state}
              className={me ? "hidden" : "text-base md:min-h-14 md:px-8 md:text-lg"}
            />
            <Alert tone="info">{NO_GUARANTEE}</Alert>
            <Steps className="md:grid-cols-2" />
            <div className="flex flex-wrap items-center gap-3">
              <EnterButton />
              <ScrollLink to="redes" variant="ghost">
                REDES SOCIAIS
              </ScrollLink>
            </div>
          </div>
        </Container>
      </section>

      <section id="redes" aria-labelledby="redes-titulo" className="t7-section t7-section-anchor">
        <Container>
          <SectionHead n="03" title="REDES SOCIAIS" id="redes-titulo" />
          <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
            {SOCIAL_LINKS.map((s, i) => (
              <li key={s.id}>
                <Reveal index={i}>
                  <a
                    href={s.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="t7-card t7-lock block no-underline"
                  >
                    <CornerBrackets lock />
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="t7-h3">{s.name}</h3>
                      <ExternalLink aria-hidden="true" className="size-5 text-text-2" />
                    </div>
                    <p className="t7-mono mt-2 text-red">{s.handle}</p>
                    <p className="mt-1 text-sm text-text-2">{s.note}</p>
                    <span className="sr-only">(abre em nova aba)</span>
                  </a>
                </Reveal>
              </li>
            ))}
          </ul>
        </Container>
      </section>
    </>
  );
}
