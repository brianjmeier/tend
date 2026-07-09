import { Slot } from "@radix-ui/react-slot";
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
	asChild?: boolean;
	size?: "default" | "compact" | "icon";
	variant?: "surface" | "plain";
};

const buttonVariants = {
	surface: "surface-button",
	plain: "",
};

const buttonSizes = {
	default: "",
	compact: "ui-button-size-compact",
	icon: "ui-button-size-icon",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
	({ asChild = false, className, size = "default", type = "button", variant = "surface", ...props }, ref) => {
		const Comp = asChild ? Slot : "button";

		return <Comp ref={ref} type={asChild ? undefined : type} className={cn("ui-button", buttonVariants[variant], buttonSizes[size], className)} {...props} />;
	},
);

Button.displayName = "Button";
