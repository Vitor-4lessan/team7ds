import { TERMS } from "@/content/legal";
import { LegalPage } from "./LegalPage";

export default function TermsPage() {
  return (
    <LegalPage
      doc={TERMS}
      path="/termos"
      others="As Regras do clã estão na página inicial. Os dados pessoais são tratados conforme a Política de Privacidade."
    />
  );
}
