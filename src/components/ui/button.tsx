import { cva, type VariantProps } from "class-variance-authority";
import { Loader, TriangleAlert } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const buttonVariants = cva("t7-btn", {
  variants: {
    variant: {
      primary: "t7-btn-primary",
      outline: "t7-btn-outline",
      ghost: "t7-btn-ghost",
      destructive: "t7-btn-destructive",
      link: "t7-btn-link",
    },
    size: { default: "", sm: "t7-btn-sm", icon: "t7-btn-icon" },
  },
  defaultVariants: { variant: "primary", size: "default" },
});

export interface ButtonProps extends ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  /** Enviando: o botão fica desabilitado, mostra o ícone girando e o texto de `loadingText`. */
  loading?: boolean;
  loadingText?: string;
}

export function Button({
  className,
  variant,
  size,
  loading,
  loadingText,
  children,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <Loader aria-hidden="true" className="size-4 animate-spin" />
      ) : variant === "destructive" ? (
        <TriangleAlert aria-hidden="true" className="size-4" />
      ) : null}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}
