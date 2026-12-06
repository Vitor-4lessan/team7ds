import { Dialog as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const Sheet = Primitive.Root;
export const SheetTrigger = Primitive.Trigger;
export const SheetClose = Primitive.Close;
export const SheetTitle = Primitive.Title;
export const SheetDescription = Primitive.Description;

/** Gaveta: lateral esquerda (menu) ou inferior (ações do detalhe da inscrição). Foco preso, Esc e toque fora fecham. */
export function SheetContent({
  side = "left",
  className,
  children,
  ...props
}: ComponentProps<typeof Primitive.Content> & { side?: "left" | "bottom" }) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="t7-drawer-overlay" />
      <Primitive.Content className={cn(side === "left" ? "t7-drawer" : "t7-drawer-bottom", className)} {...props}>
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
