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
      ? 'text-3xl font-bold tracking-tight tabular-nums'
      : size === 'sm'
        ? 'text-sm font-semibold tabular-nums'
        : 'text-lg font-bold tabular-nums';

  if (mode === 'neutral') {
    return (
      <span className={cn(sizeClass, 'text-stone-900', className)}>
        {formatted}
      </span>
    );
  }

  const isDue = paise > 0;
  const isAdvance = paise < 0;

  const colorClass = isDue
    ? 'text-red-700'
    : isAdvance
      ? 'text-emerald-700'
      : 'text-stone-600';

  const statusText = isDue ? 'Due' : isAdvance ? 'Advance' : 'Settled';

  return (
    <span className={cn('inline-flex items-baseline gap-1.5', colorClass, className)}>
      <span className={sizeClass}>{formatted}</span>
      {showLabel ? (
        <span className="text-xs font-semibold uppercase tracking-wide">
          {statusText}
        </span>
      ) : null}
    </span>
  );
}
