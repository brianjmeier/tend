import * as CollapsiblePrimitive from "@radix-ui/react-collapsible";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from "react";
import { cn } from "@/lib/utils";

export const Collapsible = forwardRef<
	ComponentRef<typeof CollapsiblePrimitive.Root>,
	ComponentPropsWithoutRef<typeof CollapsiblePrimitive.Root>
>(({ className, ...props }, ref) => <CollapsiblePrimitive.Root ref={ref} className={cn("collapsible-root", className)} {...props} />);

export const CollapsibleTrigger = CollapsiblePrimitive.Trigger;

export const CollapsibleContent = forwardRef<
	ComponentRef<typeof CollapsiblePrimitive.Content>,
	ComponentPropsWithoutRef<typeof CollapsiblePrimitive.Content>
>(({ className, ...props }, ref) => <CollapsiblePrimitive.Content ref={ref} className={cn("collapsible-content", className)} {...props} />);

Collapsible.displayName = "Collapsible";
CollapsibleContent.displayName = "CollapsibleContent";
