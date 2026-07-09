import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from "react";
import { cn } from "@/lib/utils";

export const RadioGroup = forwardRef<
	ComponentRef<typeof RadioGroupPrimitive.Root>,
	ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>
>(({ className, ...props }, ref) => <RadioGroupPrimitive.Root ref={ref} className={cn("radio-group", className)} {...props} />);

RadioGroup.displayName = "RadioGroup";

export const RadioGroupItem = forwardRef<
	ComponentRef<typeof RadioGroupPrimitive.Item>,
	ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item>
>(({ className, ...props }, ref) => <RadioGroupPrimitive.Item ref={ref} className={cn("radio-group-item", className)} {...props} />);

RadioGroupItem.displayName = "RadioGroupItem";
