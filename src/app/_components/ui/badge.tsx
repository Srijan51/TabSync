import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-medium tracking-wide whitespace-nowrap sm:text-sm',
  {
    variants: {
      variant: {
        default: 'border-black bg-[#fff6d2] text-black',
        due: 'border-black bg-black text-white',
        advance: 'border-black bg-[#ffd801] text-black',
        warning: 'border-black bg-[#fff6d2] text-black',
        learning: 'border-black bg-[#ffd801] text-black',
        neutral: 'border-[#cccbc7] bg-[#fff6d2] text-[#666664]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
