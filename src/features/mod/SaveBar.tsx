import { Alert } from "@/components/common/Alert";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";

/** Botão "Salvar" da seção (desabilitado sem alterações) + o erro do servidor, quando houver. */
export function SaveBar({
  dirty,
  pending,
  error,
  onSave,
  label = "Salvar",
}: {
  dirty: boolean;
  pending: boolean;
  error: unknown;
  onSave: () => void;
  label?: string;
}) {
  return (
    <div className="mt-4 space-y-3">
      {error ? <Alert tone="danger">{errorMessage(error)}</Alert> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={!dirty} loading={pending} loadingText="Salvando…" onClick={onSave}>
          {label}
        </Button>
        {!dirty && !pending ? <span className="t7-help">Sem alterações.</span> : null}
      </div>
    </div>
  );
}
