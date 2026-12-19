import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[12px] text-sm font-semibold tracking-[-0.025em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0c2764] focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none sm:text-base',
  {
    variants: {
      variant: {
        default:
          'bg-[#0c2764] text-white hover:bg-[#091f52] active:bg-[#071840]',
        destructive:
          'border border-[#e2e8f0] bg-white text-[#991b1b] hover:bg-[#fef2f2] active:bg-[#fee2e2]',
        outline:
          'border border-[#e2e8f0] bg-white text-[#0f172b] hover:bg-[#f1f5f9] active:bg-[#e2e8f0]/60',
        secondary:
          'border border-[#e2e8f0] bg-[#f1f5f9] text-[#0f172b] hover:bg-[#e2e8f0] active:bg-[#cbd5e1]',
        ghost:
          'bg-transparent text-[#0f172b] hover:bg-[#f1f5f9] active:bg-[#e2e8f0]/50',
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
