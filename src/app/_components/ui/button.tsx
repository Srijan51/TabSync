import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 focus-visible:ring-offset-[#fff6d2] disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default:
          'border-[1.5px] border-black bg-[#ffd801] text-black hover:bg-[#f2cc00] active:bg-[#e6c200]',
        destructive:
          'border-[1.5px] border-black bg-black text-white hover:bg-black/85 active:bg-black/75',
        outline:
          'border-[1.5px] border-black bg-transparent text-black hover:bg-black/5 active:bg-black/10',
        secondary:
          'border-[1.5px] border-black bg-black text-white hover:bg-black/85 active:bg-black/75',
        ghost: 'text-black hover:bg-black/5 active:bg-black/10',
      },
      size: {
        default: 'min-h-[48px] px-7 py-3',
        sm: 'min-h-[44px] px-5 py-2 text-sm',
        lg: 'min-h-[54px] px-8 py-3.5 text-base',
        icon: 'min-h-[48px] min-w-[48px] p-2.5',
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
