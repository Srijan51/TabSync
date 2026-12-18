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
      ? 'font-mono text-3xl font-medium leading-[1.25] tracking-tight tabular-nums sm:text-4xl'
      : size === 'sm'
        ? 'font-mono text-sm font-medium leading-snug tabular-nums'
        : 'font-mono text-lg font-medium leading-snug tabular-nums';

  const symbolEndIdx = formatted.startsWith('₹') ? 1 : 0;
  const currencySymbol = symbolEndIdx ? '₹' : '';
  const numericText = symbolEndIdx ? formatted.slice(1) : formatted;

  const renderAmount = () => (
    <span className={cn(sizeClass, 'inline-flex items-baseline')}>
      {currencySymbol ? (
        <span className="mr-0.5 font-sans font-bold leading-none">
          {currencySymbol}
        </span>
      ) : null}
      <span>{numericText}</span>
    </span>
  );

  if (mode === 'neutral') {
    return (
      <span className={cn('text-black', className)}>{renderAmount()}</span>
    );
  }

  const isDue = paise > 0;
  const isAdvance = paise < 0;
  const statusText = isDue ? 'DUE' : isAdvance ? 'ADVANCE' : 'SETTLED';

  return (
    <span className={cn('inline-flex items-center gap-2 text-black', className)}>
      {renderAmount()}
      {showLabel ? (
        <span
          className={cn(
            'rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider',
            isDue && 'border-black bg-black text-white',
            isAdvance && 'border-black bg-[#ffd801] text-black',
            !isDue && !isAdvance && 'border-[#cccbc7] bg-[#fff6d2] text-[#666664]',
          )}
        >
          {statusText}
        </span>
      ) : null}
    </span>
  );
}
