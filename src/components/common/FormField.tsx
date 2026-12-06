import { CircleCheck, CircleX } from "lucide-react";
import { forwardRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface FormFieldProps extends Omit<ComponentProps<"input">, "id" | "aria-invalid" | "required"> {
  id: string;
  label: string;
  required?: boolean;
  help?: string | undefined;
  error?: string | undefined;
  /** Campo preenchido, válido e já visitado (nunca mostrar "válido" em campo vazio). */
  valid?: boolean;
  mono?: boolean;
  /** Controle extra à direita, dentro do campo (ex.: mostrar/ocultar senha). */
  extra?: ReactNode;
}

/** Rótulo sempre visível + campo (48 px, 16 px de fonte) + ajuda e erro ligados por `aria-describedby`. */
export const FormField = forwardRef<HTMLInputElement, FormFieldProps>(function FormField(
  { id, label, required, help, error, valid, mono, extra, className, ...input },
  ref,
) {
  const helpId = help ? `${id}-help` : undefined;
  const errId = error ? `${id}-erro` : undefined;
  const showStatus = !!error || !!valid;
  return (
    <div className={className}>
      <label htmlFor={id} className="t7-label mb-2 block">
        {label}
        {required ? <span className="normal-case tracking-normal"> (obrigatório)</span> : null}
      </label>
      <div className="t7-field">
        <input
          id={id}
          ref={ref}
          className={cn("t7-input", mono && "font-mono", extra ? "has-icons" : showStatus && "has-icon")}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          aria-describedby={[helpId, errId].filter(Boolean).join(" ") || undefined}
          {...input}
        />
        {showStatus || extra ? (
          <div className="t7-field-icons">
            {error ? (
              <CircleX aria-hidden="true" className="size-5 text-danger" />
            ) : valid ? (
              <>
                <CircleCheck aria-hidden="true" className="size-5 text-ok" />
                <span className="sr-only">Válido</span>
              </>
            ) : null}
            {extra}
          </div>
        ) : null}
      </div>
      {help ? (
        <p id={helpId} className="t7-help mt-2">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={errId} className="t7-error mt-2">
          <CircleX aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
});
