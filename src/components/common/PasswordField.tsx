import { Eye, EyeOff } from "lucide-react";
import { forwardRef, useState } from "react";
import { FormField, type FormFieldProps } from "./FormField";

/** Campo de senha com mostrar/ocultar (`aria-pressed`). Use `autoComplete="new-password"` no cadastro e `current-password` no login. */
export const PasswordField = forwardRef<HTMLInputElement, Omit<FormFieldProps, "type" | "extra">>(
  function PasswordField(props, ref) {
    const [shown, setShown] = useState(false);
    return (
      <FormField
        {...props}
        ref={ref}
        type={shown ? "text" : "password"}
        extra={
          <button
            type="button"
            aria-pressed={shown}
            aria-label={shown ? "Ocultar senha" : "Mostrar senha"}
            onClick={() => setShown((v) => !v)}
          >
            {shown ? <EyeOff aria-hidden="true" className="size-5" /> : <Eye aria-hidden="true" className="size-5" />}
          </button>
        }
      />
    );
  },
);
