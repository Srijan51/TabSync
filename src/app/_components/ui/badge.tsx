import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'text-[#1c1b19]',
        due: 'text-[#b33b2e]',
        advance: 'text-[#1b6354]',
        warning: 'text-[#7d5714]',
        learning: 'text-[#7d5714]',
        neutral: 'font-normal normal-case tracking-normal text-[#76726b]',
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
