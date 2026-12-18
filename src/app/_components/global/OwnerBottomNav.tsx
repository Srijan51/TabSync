'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Brain, CalendarCheck2, Tag } from 'lucide-react';
import { cn } from '../ui/utils';

const NAV_ITEMS = [
  { href: '/today', label: 'Today', icon: CalendarCheck2 },
  { href: '/customers', label: 'Ledger', icon: BookOpen },
  { href: '/catalog', label: 'Prices', icon: Tag },
  { href: '/memory', label: 'Memory', icon: Brain },
] as const;

export function OwnerBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Owner primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-black bg-[#fff6d2] md:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-4 gap-1 px-2 py-2">
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex min-h-[48px] items-center justify-center gap-1 rounded-full border-[1.5px] px-2 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black sm:text-sm',
                isActive
                  ? 'border-black bg-[#ffd801] text-black'
                  : 'border-transparent text-black hover:border-black/30',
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
