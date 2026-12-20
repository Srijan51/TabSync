import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[12px] text-sm font-semibold tracking-[-0.025em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c1b19] focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none sm:text-base',
  {
    variants: {
      variant: {
        default:
          'bg-[#d95d4e] text-white hover:bg-[#c54d3f] active:bg-[#b33b2e]',
        destructive:
          'border border-[#e6e2da] bg-white text-[#b33b2e] hover:bg-[#faf9f6] active:bg-[#f7f5f0]',
        outline:
          'border border-[#e6e2da] bg-white text-[#1c1b19] hover:bg-[#faf9f6] active:bg-[#f7f5f0]',
        secondary:
          'border border-[#e6e2da] bg-[#f7f5f0] text-[#1c1b19] hover:bg-[#faf9f6] active:bg-[#e6e2da]',
        ghost:
          'bg-transparent text-[#1c1b19] hover:bg-[#f7f5f0] active:bg-[#e6e2da]/60',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2.5',
        sm: 'min-h-[38px] px-3 py-1.5 text-sm',
        lg: 'min-h-[48px] px-6 py-3 text-base',
        icon: 'min-h-[44px] min-w-[44px] p-2.5',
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
