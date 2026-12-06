import { useEffect, useRef } from "react";
import { Crosshair } from "@/components/hud/Crosshair";
import { Container } from "@/components/layout/Container";
import { buttonVariants } from "@/components/ui/button";
import { usePageTitle } from "@/lib/page";
import { cn } from "@/lib/cn";

/** Falha ao baixar um pedaço do site (normalmente porque o site foi atualizado enquanto a aba estava aberta). */
export const isChunkError = (e: unknown) =>
  /dynamically imported module|importing a module script failed|loading chunk|loading css chunk|failed to fetch/i.test(
    e instanceof Error ? `${e.name} ${e.message}` : String(e),
  );

/**
 * Tela de erro inesperado. Não mostra detalhes técnicos (nem mensagem, nem pilha): só orienta a recarregar.
 * Não é carregada sob demanda (`lazy`): se o download de um pedaço falhou, este aqui precisa estar à mão.
 */
export default function ErrorPage({ chunk = false }: { chunk?: boolean }) {
  usePageTitle(chunk ? "Site atualizado" : "Algo deu errado");
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => h1.current?.focus(), []);
  return (
    <Container className="flex flex-col items-center gap-6 py-20 text-center">
      <Crosshair size={96} className="text-red" />
      <h1 ref={h1} className="t7-h1" tabIndex={-1} data-focus-target="">
        {chunk ? "O site foi atualizado" : "Algo deu errado"}
      </h1>
      <p role="alert" className="max-w-[56ch] text-text-2">
        {chunk
          ? "Há uma versão nova do site. Recarregue a página para continuar."
          : "Ocorreu um erro inesperado nesta tela. Recarregue a página; se continuar, fale com a equipe pela página de Contato."}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={buttonVariants({ variant: "primary" })}
        >
          Recarregar a página
        </button>
        {/* link comum (recarrega tudo): garante que nada do estado com erro permaneça */}
        <a href="/" className={cn(buttonVariants({ variant: "outline" }), "no-underline")}>
          Ir para o início
        </a>
      </div>
    </Container>
  );
}
