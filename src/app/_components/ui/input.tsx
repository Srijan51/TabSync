import * as React from 'react';
import { cn } from './utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex min-h-[44px] w-full rounded-[12px] border border-[#e2e8f0] bg-white px-4 py-2.5 text-base text-[#0f172b] placeholder:text-[#62748e] focus-visible:border-[#0c2764] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#0c2764] disabled:cursor-not-allowed disabled:bg-[#f1f5f9] disabled:text-[#62748e]',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
