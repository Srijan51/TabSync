import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 text-xs font-medium tracking-wide whitespace-nowrap sm:text-sm',
  {
    variants: {
      variant: {
        default: 'font-semibold text-black',
        due: 'font-bold text-black uppercase',
        advance: 'font-bold text-black',
        warning: 'font-semibold text-black',
        learning: 'font-medium text-[#666664]',
        neutral: 'font-normal text-[#666664]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
  VariantProps<typeof badgeVariants> { }

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
