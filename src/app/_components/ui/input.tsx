import * as React from 'react';
import { cn } from './utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex min-h-[48px] w-full rounded-[16px] border-[1.5px] border-[#cccbc7] bg-white px-4 py-3 text-base text-black placeholder:text-[#666664] focus-visible:border-black focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#fff6d2]/60 disabled:opacity-60',
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
