import { AlertDialog as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const AlertDialog = Primitive.Root;

/** Conteúdo do diálogo de confirmação: fica acima dos efeitos de tela (scanlines e grão). */
export function AlertDialogContent({ className, children, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="t7-overlay" />
      <Primitive.Content className={cn("t7-dialog", className)} {...props}>
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export const AlertDialogTitle = Primitive.Title;
export const AlertDialogDescription = Primitive.Description;
export const AlertDialogCancel = Primitive.Cancel;
