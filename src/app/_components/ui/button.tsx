import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default: 'bg-blue-900 text-white hover:bg-blue-800 active:bg-blue-950',
        destructive: 'bg-red-700 text-white hover:bg-red-800 active:bg-red-900',
        outline:
          'border border-[#E5E0D8] bg-white text-stone-900 hover:bg-stone-50 active:bg-stone-100',
        secondary:
          'bg-stone-100 text-stone-900 hover:bg-stone-200 active:bg-stone-300',
        ghost: 'text-stone-700 hover:bg-stone-100 hover:text-stone-900',
      },
      size: {
        default: 'min-h-[48px] px-4 py-2.5',
        sm: 'min-h-[44px] px-3 py-2 text-sm',
        lg: 'min-h-[52px] px-6 py-3 text-base',
        icon: 'min-h-[48px] min-w-[48px] p-2',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
