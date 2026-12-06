import { Check, Monitor, Moon, Sparkles, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { setMotionReduced, useReducedMotion } from "@/lib/media";
import { resolveTheme, setThemePref, useThemePref, type ThemePref } from "@/lib/theme";

const OPTIONS: Array<{ value: ThemePref; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Claro", Icon: Sun },
  { value: "dark", label: "Escuro", Icon: Moon },
  { value: "system", label: "Sistema", Icon: Monitor },
];

/** Claro · Escuro · Sistema. A escolha é a única coisa guardada no navegador. */
export function ThemeSwitch() {
  const pref = useThemePref();
  // As animações já vêm ligadas (D27); aqui quem quiser pode reduzi-las, e voltar a ligá-las.
  const reduced = useReducedMotion();
  const Current = resolveTheme(pref) === "dark" ? Moon : Sun;
  const label = OPTIONS.find((o) => o.value === pref)?.label ?? "Sistema";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Tema: ${label}. Alterar tema`}>
          <Current aria-hidden="true" className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup value={pref} onValueChange={(v) => setThemePref(v as ThemePref)} aria-label="Tema">
          {OPTIONS.map(({ value, label: l, Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon aria-hidden="true" className="size-4" />
              <span className="flex-1">{l}</span>
              {pref === value ? <Check aria-hidden="true" className="size-4 text-red" /> : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator className="my-1 h-px bg-border" />
        <DropdownMenuItem onSelect={() => setMotionReduced(!reduced)}>
          <Sparkles aria-hidden="true" className="size-4" />
          <span className="flex-1">{reduced ? "Animações: reduzidas" : "Animações: ligadas"}</span>
          <span className="t7-kicker normal-case">{reduced ? "Ligar" : "Reduzir"}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
