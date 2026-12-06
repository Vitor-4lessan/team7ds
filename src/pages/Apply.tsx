import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Alert } from "@/components/common/Alert";
import { AuthCard } from "@/components/common/AuthCard";
import { LoadingState } from "@/components/common/states";
import { Container } from "@/components/layout/Container";
import { Button } from "@/components/ui/button";
import { ApplyForm } from "@/features/account/ApplyForm";
import { usePublicStatus } from "@/features/account/hooks";
import { keys } from "@/lib/query";
import { usePageTitle } from "@/lib/page";

export default function ApplyPage() {
  usePageTitle("Recrutamento");
  const status = usePublicStatus();
  const qc = useQueryClient();
  const recheck = () => void qc.invalidateQueries({ queryKey: keys.publicStatus });

  return (
    <Container className="py-8 md:py-12">
      <div className="flex justify-center">
        {status.state === "open" ? (
          <AuthCard
            registerOpen
            title="NOVO RECRUTAMENTO"
            description="Preencha seus dados para solicitar entrada no clã."
          >
            <ApplyForm onClosed={recheck} />
          </AuthCard>
        ) : status.state === "loading" ? (
          <AuthCard registerOpen={false} title="RECRUTAMENTO">
            <LoadingState rows={5} label="Verificando o recrutamento…" />
          </AuthCard>
        ) : (
          <AuthCard registerOpen={false} title="RECRUTAMENTO">
            <div className="space-y-4">
              {status.state === "closed" ? (
                <Alert tone="warn" className="p-5" title="Novos cadastros não estão sendo aceitos no momento." />
              ) : (
                <>
                  <Alert tone="neutral" className="p-5">
                    Não foi possível verificar o recrutamento agora.
                  </Alert>
                  <Button variant="ghost" onClick={recheck}>
                    Tentar de novo
                  </Button>
                </>
              )}
              <p className="text-sm text-text-2">
                Já tem conta?{" "}
                <Link to="/login" className="text-red underline underline-offset-4">
                  Entrar
                </Link>
              </p>
            </div>
          </AuthCard>
        )}
      </div>
    </Container>
  );
}
