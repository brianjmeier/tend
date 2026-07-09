import * as DialogPrimitive from "@radix-ui/react-dialog";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from "react";
import { cn } from "@/lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;
export const DialogDescription = DialogPrimitive.Description;

export const DialogContent = forwardRef<
	ComponentRef<typeof DialogPrimitive.Content>,
	ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ children, className, ...props }, ref) => (
	<DialogPrimitive.Portal>
		<div className="layer-host" data-kind="modal">
			<DialogPrimitive.Overlay className="modal-scrim" />
			<DialogPrimitive.Content ref={ref} className={cn("modal-shell", className)} {...props}>
				{children}
			</DialogPrimitive.Content>
		</div>
	</DialogPrimitive.Portal>
));

DialogContent.displayName = "DialogContent";
