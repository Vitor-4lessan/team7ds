import { cn } from "@/lib/cn";

/** Mira em SVG inline (ícone próprio). Decorativa: `aria-hidden`. */
export function Crosshair({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn("t7-crosshair", className)}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <circle cx="8" cy="8" r="4.5" />
      <path d="M8 0.5v4M8 11.5v4M0.5 8h4M11.5 8h4" />
    </svg>
  );
}
