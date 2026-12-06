import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CornerBrackets } from "@/components/hud/CornerBrackets";
import { ApiError, errorMessage, isConflict, isUncertain } from "@/lib/errors";
import { Alert } from "./Alert";

const NOTE_MAX = 500;
/** Nesses casos o estado já mudou ou a pessoa não pode: fecha e avisa. Nos demais, o diálogo fica aberto. */
const CLOSE_CODES = new Set(["FORBIDDEN", "NOT_FOUND"]);

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Resumo do efeito real da ação (o que muda, para quem). */
  summary: ReactNode;
  confirmLabel: string;
  variant?: "primary" | "destructive" | "outline";
  /** Mostra o campo "Nota interna (opcional)", até 500 caracteres. */
  withNote?: boolean;
  onConfirm: (note?: string) => Promise<unknown>;
  /**
   * Para onde o foco volta ao fechar. Necessário quando o diálogo abre a partir de um item de menu: o menu some no mesmo
   * instante e, sem isto, o foco ficaria no `body` (teclado e leitor de tela perdem o lugar).
   */
  returnFocusTo?: () => HTMLElement | null;
}

/**
 * Confirmação de ação importante. Ciclo: enviando (botão desabilitado, Esc travado) → sucesso fecha;
 * conflito/permissão fecha e avisa; rede/5xx ou erro de regra deixa aberto com a mensagem ("nada foi confirmado").
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  summary,
  confirmLabel,
  variant = "primary",
  withNote = false,
  onConfirm,
  returnFocusTo,
}: Props) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState("");
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteId = useId();
  const returnFocus = useRef<HTMLElement | null>(null);

  // Quem abriu o diálogo não é um `Trigger` do Radix (o estado vem de fora): guardamos o elemento focado ANTES de o
  // diálogo mover o foco e o devolvemos ao fechar (Esc, Cancelar ou sucesso).
  useLayoutEffect(() => {
    if (open) {
      const el = document.activeElement;
      returnFocus.current = el instanceof HTMLElement && el !== document.body ? el : null;
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      setSending(false);
      setError(null);
      setNote("");
    }
  }, [open]);

  async function run() {
    setSending(true);
    setError(null);
    try {
      await onConfirm(withNote && note.trim() ? note.trim() : undefined);
      onOpenChange(false);
    } catch (e) {
      if (isConflict(e) || (e instanceof ApiError && CLOSE_CODES.has(e.code))) {
        toast.error(errorMessage(e));
        onOpenChange(false);
      } else setError(e);
    } finally {
      setSending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => (!sending ? onOpenChange(o) : undefined)}>
      <AlertDialogContent
        onEscapeKeyDown={(e) => sending && e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          const wanted = returnFocusTo?.() ?? returnFocus.current;
          (wanted?.isConnected ? wanted : document.getElementById("conteudo"))?.focus();
        }}
        onOpenAutoFocus={(e) => {
          if (withNote) {
            e.preventDefault();
            noteRef.current?.focus();
          }
        }}
      >
        <CornerBrackets size={14} />
        <AlertDialogTitle className="t7-h3 mb-3">{title}</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="text-sm text-text-2">{summary}</div>
        </AlertDialogDescription>
        {withNote ? (
          <div className="mt-4">
            <label htmlFor={noteId} className="t7-label mb-2 block">
              Nota interna (opcional)
            </label>
            <div className="t7-field">
              <textarea
                id={noteId}
                ref={noteRef}
                className="t7-input"
                maxLength={NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={sending}
              />
            </div>
            <p className="t7-help mt-2">
              {note.length}/{NOTE_MAX} · só a equipe vê esta nota.
            </p>
          </div>
        ) : null}
        {error ? (
          <Alert tone="danger" className="mt-4" title={isUncertain(error) ? "Nada foi confirmado." : undefined}>
            {errorMessage(error)}
          </Alert>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="ghost" disabled={sending}>
              Cancelar
            </Button>
          </AlertDialogCancel>
          <Button variant={variant} onClick={() => void run()} loading={sending} loadingText="Enviando…">
            {error && isUncertain(error) ? "Tentar de novo" : confirmLabel}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
