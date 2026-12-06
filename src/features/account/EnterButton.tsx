import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";
import { useMe, usePublicStatus } from "./hooks";

/** "QUERO ENTRAR →": só aparece com o recrutamento aberto e sem sessão. */
export function EnterButton() {
  const { me } = useMe();
  const status = usePublicStatus();
  if (me || status.state !== "open") return null;
  return (
    <Link to="/recrutamento" className={buttonVariants({ variant: "outline" })}>
      QUERO ENTRAR →
    </Link>
  );
}
