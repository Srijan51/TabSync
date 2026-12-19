import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[12px] px-2.5 py-0.5 text-xs font-semibold uppercase tracking-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-[#f1f5f9] text-[#314158]',
        due: 'bg-[#fef2f2] text-[#991b1b]',
        advance: 'bg-[#ecfdf5] text-[#065f46]',
        warning: 'bg-[#fefce8] text-[#854d0e]',
        learning: 'bg-[#f1f5f9] text-[#0c2764]',
        neutral: 'bg-transparent px-0 py-0 font-normal normal-case tracking-normal text-[#62748e]',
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
