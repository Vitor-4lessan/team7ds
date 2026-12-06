import { Check } from "lucide-react";
import { Checkbox as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export function Checkbox({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root className={cn("t7-check", className)} {...props}>
      <Primitive.Indicator>
        <Check aria-hidden="true" className="size-4" />
      </Primitive.Indicator>
    </Primitive.Root>
  );
}
