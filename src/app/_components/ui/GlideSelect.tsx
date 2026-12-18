'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from './utils';

export interface GlideSelectOption {
  value: string;
  label: string;
  tag?: string;
}

export interface GlideSelectProps {
  options: ReadonlyArray<GlideSelectOption>;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string, option: GlideSelectOption) => void;
  ariaLabel?: string;
  placeholder?: string;
  showTags?: boolean;
  accentColor?: string;
  surfaceColor?: string;
  highlightColor?: string;
  textColor?: string;
  size?: 'sm' | 'md' | 'lg';
  radius?: number;
  menuWidth?: number | 'trigger';
  placement?: 'bottom' | 'top';
  align?: 'left' | 'right';
  popDuration?: number;
  glideDuration?: number;
  rememberPosition?: boolean;
  disabled?: boolean;
  className?: string;
}

export default function GlideSelect({
  options,
  value,
  defaultValue,
  onChange,
  ariaLabel,
  placeholder = 'Select an option…',
  showTags = false,
  accentColor = '#ffd801',
  surfaceColor = '#ffffff',
  highlightColor = '#fff6d2',
  textColor = '#000000',
  size = 'md',
  radius = 9999,
  menuWidth = 'trigger',
  placement = 'bottom',
  align = 'left',
  popDuration = 180,
  glideDuration = 220,
  rememberPosition = true,
  disabled = false,
  className,
}: GlideSelectProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(
    defaultValue ?? options[0]?.value ?? '',
  );
  const selectedValue = isControlled ? value : internalValue;
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === selectedValue),
  );
  const selectedOption = options.find((o) => o.value === selectedValue);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(selectedIndex);
  const [pillGeom, setPillGeom] = useState<{
    top: number;
    height: number;
    visible: boolean;
  }>({ top: 0, height: 0, visible: false });

  const syncPillToIndex = useCallback((idx: number) => {
    const el = optionRefs.current[idx];
    if (!el) {
      setPillGeom((prev) => ({ ...prev, visible: false }));
      return;
    }
    setPillGeom({
      top: el.offsetTop,
      height: el.offsetHeight,
      visible: true,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      syncPillToIndex(activeIndex);
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, activeIndex, syncPillToIndex, options.length]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  const openMenu = () => {
    if (disabled || options.length === 0) {
      return;
    }
    if (!rememberPosition || activeIndex < 0 || activeIndex >= options.length) {
      setActiveIndex(selectedIndex);
    } else {
      setActiveIndex(selectedIndex);
    }
    setIsOpen(true);
  };

  const selectOption = (option: GlideSelectOption, idx: number) => {
    if (!isControlled) {
      setInternalValue(option.value);
    }
    setActiveIndex(idx);
    setIsOpen(false);
    onChange?.(option.value, option);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) {
      return;
    }
    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      setActiveIndex((prev) => (prev + 1) % Math.max(1, options.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openMenu();
        return;
      }
      setActiveIndex((prev) =>
        prev - 1 < 0 ? Math.max(0, options.length - 1) : prev - 1,
      );
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (isOpen) {
        e.preventDefault();
        const opt = options[activeIndex];
        if (opt) {
          selectOption(opt, activeIndex);
        }
      }
    }
  };

  const sizeClass =
    size === 'sm'
      ? 'min-h-[44px] px-4 py-2 text-sm'
      : size === 'lg'
        ? 'min-h-[54px] px-6 py-3 text-base'
        : 'min-h-[48px] px-5 py-2.5 text-base';

  const menuRadius = radius >= 9999 ? 20 : Math.max(12, radius);

  return (
    <div ref={rootRef} className={cn('relative w-full', className)}>
      <button
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        style={{
          backgroundColor: surfaceColor,
          color: textColor,
          borderRadius: `${radius}px`,
        }}
        className={cn(
          'flex w-full items-center justify-between gap-2 border-[1.5px] border-black font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 focus-visible:ring-offset-[#fff6d2] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer',
          sizeClass,
        )}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {showTags && selectedOption?.tag ? (
            <span
              style={{ backgroundColor: accentColor, color: textColor }}
              className="shrink-0 rounded-full border border-black px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider"
            >
              {selectedOption.tag}
            </span>
          ) : null}
        </span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 transition-transform',
            isOpen && 'rotate-180',
          )}
          style={{ transitionDuration: `${popDuration}ms` }}
          aria-hidden="true"
        />
      </button>

      {isOpen ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          style={{
            backgroundColor: surfaceColor,
            color: textColor,
            borderRadius: `${menuRadius}px`,
            width: menuWidth === 'trigger' ? '100%' : `${menuWidth}px`,
            transitionDuration: `${popDuration}ms`,
          }}
          className={cn(
            'absolute z-50 max-h-72 overflow-y-auto border-[1.5px] border-black p-1.5 shadow-[0_4px_12px_rgba(70,58,0,0.12)] animate-in fade-in zoom-in-95',
            placement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          <div className="relative">
            <div
              aria-hidden="true"
              style={{
                backgroundColor: highlightColor,
                transform: `translateY(${pillGeom.top}px)`,
                height: `${pillGeom.height}px`,
                opacity: pillGeom.visible ? 1 : 0,
                transitionProperty: 'transform, height, opacity',
                transitionDuration: `${glideDuration}ms`,
                transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              className="pointer-events-none absolute inset-x-0 top-0 rounded-full border border-black/15"
            />

            {options.map((option, idx) => {
              const isSelected = option.value === selectedValue;
              return (
                <button
                  key={option.value}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onClick={() => selectOption(option, idx)}
                  className="relative z-10 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-full px-3.5 py-2 text-left text-sm font-medium transition-colors cursor-pointer"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      style={{
                        backgroundColor: isSelected ? accentColor : 'transparent',
                        borderColor: isSelected ? '#000000' : 'transparent',
                      }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                    >
                      {isSelected ? (
                        <Check className="h-3.5 w-3.5 text-black" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        'truncate',
                        isSelected ? 'font-bold' : 'font-medium',
                      )}
                    >
                      {option.label}
                    </span>
                  </span>

                  {showTags && option.tag ? (
                    <span
                      style={{
                        backgroundColor: isSelected ? accentColor : highlightColor,
                        color: textColor,
                      }}
                      className="shrink-0 rounded-full border border-black/30 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider"
                    >
                      {option.tag}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
