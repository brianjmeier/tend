import * as SheetPrimitive from "@radix-ui/react-dialog";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from "react";
import { cn } from "@/lib/utils";

export const Sheet = SheetPrimitive.Root;
export const SheetTrigger = SheetPrimitive.Trigger;
export const SheetClose = SheetPrimitive.Close;
export const SheetTitle = SheetPrimitive.Title;
export const SheetDescription = SheetPrimitive.Description;

export const SheetContent = forwardRef<
	ComponentRef<typeof SheetPrimitive.Content>,
	ComponentPropsWithoutRef<typeof SheetPrimitive.Content>
>(({ children, className, ...props }, ref) => (
	<SheetPrimitive.Portal>
		<div className="session-fullscreen-layer" data-kind="sheet">
			<SheetPrimitive.Overlay className="session-fullscreen-scrim" />
			<SheetPrimitive.Content ref={ref} className={cn("sheet-content", className)} {...props}>
				{children}
			</SheetPrimitive.Content>
		</div>
	</SheetPrimitive.Portal>
));

SheetContent.displayName = "SheetContent";
