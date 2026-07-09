import * as SwitchPrimitive from "@radix-ui/react-switch";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from "react";
import { cn } from "@/lib/utils";

export const Switch = forwardRef<
	ComponentRef<typeof SwitchPrimitive.Root>,
	ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
	<SwitchPrimitive.Root ref={ref} className={cn("switch-control", className)} {...props}>
		<SwitchPrimitive.Thumb className="switch-thumb" />
	</SwitchPrimitive.Root>
));

Switch.displayName = "Switch";
