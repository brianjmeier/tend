import * as ToolbarPrimitive from "@radix-ui/react-toolbar";
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import { cn } from "@/lib/utils";

export const Toolbar = forwardRef<
	ElementRef<typeof ToolbarPrimitive.Root>,
	ComponentPropsWithoutRef<typeof ToolbarPrimitive.Root>
>(({ className, ...props }, ref) => <ToolbarPrimitive.Root ref={ref} className={cn("toolbar-root", className)} {...props} />);
Toolbar.displayName = ToolbarPrimitive.Root.displayName;

export const ToolbarButton = forwardRef<
	ElementRef<typeof ToolbarPrimitive.Button>,
	ComponentPropsWithoutRef<typeof ToolbarPrimitive.Button>
>(({ className, type = "button", ...props }, ref) => (
	<ToolbarPrimitive.Button ref={ref} type={type} className={cn("toolbar-button", className)} {...props} />
));
ToolbarButton.displayName = ToolbarPrimitive.Button.displayName;
