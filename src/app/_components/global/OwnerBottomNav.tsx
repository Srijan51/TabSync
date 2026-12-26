'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Brain, CalendarCheck2, ScanText, Tag } from 'lucide-react';
import { cn } from '../ui/utils';

const NAV_ITEMS = [
  { href: '/today', label: 'Dashboard', icon: CalendarCheck2 },
  { href: '/customers', label: 'Ledger', icon: BookOpen },
  { href: '/catalog', label: 'Catalogue', icon: Tag },
  { href: '/memory', label: 'Memory', icon: Brain },
  { href: '/ocr', label: 'Khata OCR', icon: ScanText },
] as const;

export function OwnerBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Owner primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e6e2da] bg-white md:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 py-2">
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] px-2 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c1b19] sm:text-sm',
                isActive
                  ? 'bg-[#f7f5f0] font-semibold text-[#1c1b19]'
                  : 'text-[#4f4c47] hover:bg-[#faf9f6] hover:text-[#1c1b19]',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
