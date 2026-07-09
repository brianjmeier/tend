import * as ToastPrimitive from "@radix-ui/react-toast";
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import { cn } from "@/lib/utils";

export const ToastProvider = ToastPrimitive.Provider;

export const Toast = forwardRef<
	ElementRef<typeof ToastPrimitive.Root>,
	ComponentPropsWithoutRef<typeof ToastPrimitive.Root>
>(({ className, ...props }, ref) => <ToastPrimitive.Root ref={ref} className={cn("toast-root", className)} {...props} />);
Toast.displayName = ToastPrimitive.Root.displayName;

export const ToastDescription = forwardRef<
	ElementRef<typeof ToastPrimitive.Description>,
	ComponentPropsWithoutRef<typeof ToastPrimitive.Description>
>(({ className, ...props }, ref) => <ToastPrimitive.Description ref={ref} className={cn("toast-description", className)} {...props} />);
ToastDescription.displayName = ToastPrimitive.Description.displayName;

export const ToastClose = forwardRef<
	ElementRef<typeof ToastPrimitive.Close>,
	ComponentPropsWithoutRef<typeof ToastPrimitive.Close>
>(({ className, ...props }, ref) => <ToastPrimitive.Close ref={ref} className={cn("toast-close", className)} {...props} />);
ToastClose.displayName = ToastPrimitive.Close.displayName;

export const ToastViewport = forwardRef<
	ElementRef<typeof ToastPrimitive.Viewport>,
	ComponentPropsWithoutRef<typeof ToastPrimitive.Viewport>
>(({ className, ...props }, ref) => <ToastPrimitive.Viewport ref={ref} className={cn("toast-viewport", className)} {...props} />);
ToastViewport.displayName = ToastPrimitive.Viewport.displayName;
