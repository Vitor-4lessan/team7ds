import { useSearchParams } from "react-router";
import { Alert } from "@/components/common/Alert";
import { AuthCard } from "@/components/common/AuthCard";
import { Container } from "@/components/layout/Container";
import { usePublicStatus } from "@/features/account/hooks";
import { LoginForm } from "@/features/account/LoginForm";
import { usePageTitle } from "@/lib/page";

export default function LoginPage() {
  usePageTitle("Entrar");
  const [params] = useSearchParams();
  const status = usePublicStatus();
  const open = status.state === "open";
  return (
    <Container className="py-8 md:py-12">
      <AuthCard registerOpen={open} title="ENTRAR" description="Use o UID do Blood Strike e sua senha.">
        {params.get("expired") === "1" ? (
          <Alert tone="warn" className="mb-4">
            Sua sessão expirou. Entre novamente.
          </Alert>
        ) : null}
        <LoginForm from={params.get("from")} registerOpen={open} />
      </AuthCard>
    </Container>
  );
}
