import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** `page`: páginas públicas e do jogador (máx. 1200 px); `app`: áreas da equipe (máx. 1440 px). */
export function Container({
  variant = "page",
  className,
  ...props
}: ComponentProps<"div"> & { variant?: "page" | "app" }) {
  return <div className={cn(variant === "page" ? "container-page" : "container-app", className)} {...props} />;
}
