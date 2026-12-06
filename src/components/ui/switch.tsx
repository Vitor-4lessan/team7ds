import { Switch as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export function Switch({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root className={cn("t7-switch", className)} {...props}>
      <Primitive.Thumb asChild>
        <span />
      </Primitive.Thumb>
    </Primitive.Root>
  );
}
