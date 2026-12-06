import { Check, CircleX } from "lucide-react";
import { RadioGroup, RadioGroupIndicator, RadioGroupItem } from "@/components/ui/radio-group";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

/** Escolha única como grupo de rádio (≤ 3 opções): o marcado tem borda, ícone e texto — nunca só cor. */
export function ChoiceGroup<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  error,
  required,
  disabled,
}: {
  id: string;
  label: string;
  options: ChoiceOption<T>[];
  value: T | undefined;
  onChange: (v: T) => void;
  error?: string | undefined;
  required?: boolean;
  disabled?: boolean;
}) {
  const errId = error ? `${id}-erro` : undefined;
  return (
    <div>
      <span id={`${id}-rotulo`} className="t7-label mb-2 block">
        {label}
        {required ? <span className="normal-case tracking-normal"> (obrigatório)</span> : null}
      </span>
      <RadioGroup
        id={id}
        aria-labelledby={`${id}-rotulo`}
        aria-invalid={error ? true : undefined}
        aria-describedby={errId}
        value={value ?? ""} // sempre controlado: evita o aviso "uncontrolled to controlled" do Radix
        onValueChange={(v) => onChange(v as T)}
        disabled={disabled}
      >
        {options.map((o) => (
          <RadioGroupItem key={o.value} value={o.value} id={`${id}-${o.value}`}>
            <RadioGroupIndicator asChild>
              <Check aria-hidden="true" className="size-4 text-red" />
            </RadioGroupIndicator>
            {o.label}
          </RadioGroupItem>
        ))}
      </RadioGroup>
      {error ? (
        <p id={errId} className="t7-error mt-2">
          <CircleX aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
