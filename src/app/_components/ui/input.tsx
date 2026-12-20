import * as React from 'react';
import { cn } from './utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex min-h-[44px] w-full rounded-[12px] border border-[#e6e2da] bg-white px-4 py-2.5 text-base text-[#1c1b19] placeholder:text-[#76726b] focus-visible:border-[#1c1b19] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#1c1b19] disabled:cursor-not-allowed disabled:bg-[#f7f5f0] disabled:text-[#76726b]',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
