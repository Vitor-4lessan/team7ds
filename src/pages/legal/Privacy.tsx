import { PRIVACY } from "@/content/legal";
import { LegalPage } from "./LegalPage";

export default function PrivacyPage() {
  return (
    <LegalPage
      doc={PRIVACY}
      path="/privacidade"
      others="Este texto descreve o funcionamento atual do site e pode ser atualizado. Dúvidas ou pedidos sobre seus dados: página Contato."
    />
  );
}
