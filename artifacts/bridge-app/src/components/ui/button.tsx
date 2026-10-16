import * as React from "react";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import { motion } from "framer-motion";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "secondary" | "outline" | "ghost" | "danger" | "glass";
  size?: "sm" | "md" | "lg" | "icon" | "default";
  isLoading?: boolean;
}

const baseStyles = "inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-medium ring-offset-background transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]";

const variants = {
  default: "bg-gradient-to-r from-primary to-indigo-500 text-primary-foreground shadow-lg shadow-primary/25 hover:shadow-primary/40 hover:from-primary/90 hover:to-indigo-400 border border-white/10",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-white/5 shadow-md",
  outline: "border-2 border-border bg-transparent hover:bg-secondary/50 text-foreground",
  ghost: "hover:bg-secondary/50 hover:text-foreground text-muted-foreground",
  danger: "bg-gradient-to-r from-destructive to-red-500 text-destructive-foreground shadow-lg shadow-destructive/25 hover:from-destructive/90 hover:to-red-400 border border-white/10",
  glass: "bg-white/5 backdrop-blur-md border border-white/10 text-white hover:bg-white/10 shadow-xl",
};

const sizes = {
  sm: "h-9 px-4",
  md: "h-11 px-6 py-2",
  lg: "h-12 px-8 text-base",
  icon: "h-11 w-11",
  default: "h-11 px-6 py-2",
};


export function buttonVariants({ variant = "default", size = "md", className }: { variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; className?: string } = {}) {
  return cn(baseStyles, variants[variant ?? "default"], sizes[size ?? "md"], className);
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "md", isLoading, children, disabled, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

export { Button };
