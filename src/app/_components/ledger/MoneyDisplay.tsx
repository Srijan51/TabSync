import { cn } from '../ui/utils';

export function formatPaiseToRupees(paise: number): string {
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  const formattedWhole = whole.toLocaleString('en-IN');
  return rem === 0
    ? `₹${formattedWhole}`
    : `₹${formattedWhole}.${String(rem).padStart(2, '0')}`;
}

export function paiseToInputRupees(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

export function rupeesInputToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.round(num * 100);
}

export interface MoneyDisplayProps {
  paise: number;
  mode?: 'balance' | 'neutral';
  size?: 'sm' | 'md' | 'hero';
  showLabel?: boolean;
  className?: string;
}

export function MoneyDisplay({
  paise,
  mode = 'balance',
  size = 'md',
  showLabel = true,
  className,
}: MoneyDisplayProps) {
  const formatted = formatPaiseToRupees(paise);

  const sizeClass =
    size === 'hero'
      ? 'text-3xl font-bold leading-tight tracking-[-0.025em] tabular-nums sm:text-4xl'
      : size === 'sm'
        ? 'text-sm font-semibold leading-snug tabular-nums'
        : 'text-lg font-semibold leading-snug tabular-nums';

  const symbolEndIdx = formatted.startsWith('₹') ? 1 : 0;
  const currencySymbol = symbolEndIdx ? '₹' : '';
  const numericText = symbolEndIdx ? formatted.slice(1) : formatted;

  const renderAmount = () => (
    <span className={cn(sizeClass, 'inline-flex items-baseline font-display')}>
      {currencySymbol ? (
        <span className="mr-0.5 font-display font-normal leading-none text-[#62748e]">
          {currencySymbol}
        </span>
      ) : null}
      <span>{numericText}</span>
    </span>
  );

  if (mode === 'neutral') {
    return (
      <span className={cn('text-[#0f172b]', className)}>{renderAmount()}</span>
    );
  }

  const isDue = paise > 0;
  const isAdvance = paise < 0;
  const statusText = isDue ? 'DUE' : isAdvance ? 'ADVANCE' : 'SETTLED';

  return (
    <span className={cn('inline-flex items-center gap-2 text-[#0f172b]', className)}>
      {renderAmount()}
      {showLabel ? (
        <span
          className={cn(
            'rounded-[12px] px-2.5 py-0.5 text-xs font-semibold uppercase tracking-tight',
            isDue && 'bg-[#fef2f2] text-[#991b1b]',
            isAdvance && 'bg-[#ecfdf5] text-[#065f46]',
            !isDue && !isAdvance && 'bg-[#f1f5f9] text-[#62748e]',
          )}
        >
          {statusText}
        </span>
      ) : null}
    </span>
  );
}
