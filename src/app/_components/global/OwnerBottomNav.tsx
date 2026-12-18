'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, Brain, CalendarCheck2 } from 'lucide-react';
import { cn } from '../ui/utils';

const NAV_ITEMS = [
  { href: '/today', label: 'Today', icon: CalendarCheck2 },
  { href: '/customers', label: 'Ledger', icon: BookOpen },
  { href: '/memory', label: 'Memory', icon: Brain },
] as const;

export function OwnerBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Owner primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E0D8] bg-white/95 backdrop-blur md:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-3">
        {NAV_ITEMS.map((item) => {
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-2 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-900',
                isActive
                  ? 'border-t-2 border-blue-900 text-blue-900'
                  : 'text-stone-600 hover:bg-stone-50 hover:text-stone-900',
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
