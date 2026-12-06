import { Link } from "react-router";
import { Crosshair } from "@/components/hud/Crosshair";
import { Container } from "@/components/layout/Container";
import { buttonVariants } from "@/components/ui/button";
import { usePageTitle } from "@/lib/page";

export default function NotFoundPage() {
  usePageTitle("Página não encontrada");
  return (
    <Container className="flex flex-col items-center gap-6 py-20 text-center">
      <Crosshair size={96} className="text-red" />
      <h1 className="t7-h1" tabIndex={-1} data-focus-target="">
        Página não encontrada
      </h1>
      <p className="max-w-[56ch] text-text-2">O endereço que você abriu não existe ou foi movido.</p>
      <Link to="/" className={buttonVariants({ variant: "primary" })}>
        Voltar ao início
      </Link>
    </Container>
  );
}
