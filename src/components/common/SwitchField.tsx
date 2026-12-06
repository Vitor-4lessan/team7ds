import { useId } from "react";
import { Switch } from "@/components/ui/switch";

/** Interruptor com rótulo e o texto "Ligado"/"Desligado" (o estado nunca depende só da cor). */
export function SwitchField({
  label,
  help,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-describedby={help ? `${id}-ajuda` : undefined}
        className="mt-0.5"
      />
      <div>
        <label htmlFor={id} className="cursor-pointer">
          {label} <span className="t7-kicker normal-case">({checked ? "Ligado" : "Desligado"})</span>
        </label>
        {help ? (
          <p id={`${id}-ajuda`} className="t7-help mt-1">
            {help}
          </p>
        ) : null}
      </div>
    </div>
  );
}
