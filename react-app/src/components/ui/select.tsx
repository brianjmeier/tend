import * as SelectPrimitive from "@radix-ui/react-select";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from "react";
import { cn } from "@/lib/utils";

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export const SelectItemText = SelectPrimitive.ItemText;

export const SelectTrigger = forwardRef<
	ComponentRef<typeof SelectPrimitive.Trigger>,
	ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
	<SelectPrimitive.Trigger ref={ref} className={cn("field-picker-button", className)} {...props}>
		{children}
		<SelectPrimitive.Icon className="chevron" aria-hidden="true">
			v
		</SelectPrimitive.Icon>
	</SelectPrimitive.Trigger>
));

SelectTrigger.displayName = "SelectTrigger";

export const SelectContent = forwardRef<
	ComponentRef<typeof SelectPrimitive.Content>,
	ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", sideOffset = 6, ...props }, ref) => (
	<SelectPrimitive.Portal>
		<SelectPrimitive.Content ref={ref} position={position} sideOffset={sideOffset} className={cn("model-option-list", className)} {...props}>
			<SelectPrimitive.ScrollUpButton className="select-scroll-button" aria-hidden="true">
				^
			</SelectPrimitive.ScrollUpButton>
			<SelectPrimitive.Viewport>{children}</SelectPrimitive.Viewport>
			<SelectPrimitive.ScrollDownButton className="select-scroll-button" aria-hidden="true">
				v
			</SelectPrimitive.ScrollDownButton>
		</SelectPrimitive.Content>
	</SelectPrimitive.Portal>
));

SelectContent.displayName = "SelectContent";

export const SelectItem = forwardRef<
	ComponentRef<typeof SelectPrimitive.Item>,
	ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
	<SelectPrimitive.Item ref={ref} className={cn("model-option-button", className)} {...props}>
		<SelectPrimitive.ItemIndicator className="select-item-indicator">
			<span className="select-item-check" aria-hidden="true" />
		</SelectPrimitive.ItemIndicator>
		{children}
	</SelectPrimitive.Item>
));

SelectItem.displayName = "SelectItem";
