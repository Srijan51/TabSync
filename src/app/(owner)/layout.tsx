'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, Brain, CalendarCheck2, LogOut, Store, Tag } from 'lucide-react';
import type { HealthResponse, OwnerSessionResponse, RetrySyncResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../_components/api-client';
import { MemoryOfflineBanner } from '../_components/global/MemoryOfflineBanner';
import { OwnerBottomNav } from '../_components/global/OwnerBottomNav';
import { useToast } from '../_components/global/ToastProvider';
import { Button } from '../_components/ui/button';
import { Skeleton } from '../_components/ui/skeleton';
import { cn } from '../_components/ui/utils';

const DESKTOP_NAV_ITEMS = [
  { href: '/today', label: 'Today', icon: CalendarCheck2 },
  { href: '/customers', label: 'Ledger', icon: BookOpen },
  { href: '/catalog', label: 'Price List', icon: Tag },
  { href: '/memory', label: 'Memory', icon: Brain },
] as const;

export default function OwnerShellLayout({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { showToast } = useToast();
  const isLoginPage = pathname === '/login';

  const [authState, setAuthState] = useState<
    'checking' | 'authenticated' | 'unauthenticated'
  >('checking');
  const [shop, setShop] = useState<OwnerSessionResponse['shop']>(null);
  const [health, setHealth] = useState<{
    memoryOnline: boolean;
    pendingSyncCount: number;
  }>({ memoryOnline: true, pendingSyncCount: 0 });
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isRetryingSync, setIsRetryingSync] = useState(false);

  const loadHealth = useCallback(async () => {
    try {
      const res = await apiRequest<HealthResponse>('/api/health');
      setHealth({
        memoryOnline: res.memoryLayer === 'online',
        pendingSyncCount: res.pendingMemorySyncCount,
      });
    } catch {
      // Keep last known health state if offline
    }
  }, []);

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        const res = await apiRequest<OwnerSessionResponse>(
          '/api/owner/auth/session',
        );
        if (!active) {
          return;
        }
        if (res.authenticated && res.shop) {
          setShop(res.shop);
          setAuthState('authenticated');
          if (isLoginPage) {
            router.replace('/today');
          }
        } else {
          setShop(null);
          setAuthState('unauthenticated');
          if (!isLoginPage) {
            router.replace('/login');
          }
        }
      } catch {
        if (!active) {
          return;
        }
        setShop(null);
        setAuthState('unauthenticated');
        if (!isLoginPage) {
          router.replace('/login');
        }
      }
    };

    void checkSession();
    return () => {
      active = false;
    };
  }, [isLoginPage, pathname, router]);

  useEffect(() => {
    if (isLoginPage || authState !== 'authenticated') {
      return;
    }
    const timer = setTimeout(() => {
      void loadHealth();
    }, 0);
    return () => clearTimeout(timer);
  }, [isLoginPage, authState, pathname, loadHealth]);

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await apiRequest('/api/owner/auth/logout', { method: 'POST' });
    } catch {
      // Redirect to login regardless
    } finally {
      setShop(null);
      setAuthState('unauthenticated');
      setIsLoggingOut(false);
      router.replace('/login');
    }
  };

  const handleRetrySync = async () => {
    if (isRetryingSync) {
      return;
    }
    setIsRetryingSync(true);
    try {
      const res = await apiRequest<RetrySyncResponse>(
        '/api/owner/memory/retry-sync',
        { method: 'POST' },
      );
      showToast({
        title:
          res.syncedCount > 0
            ? `Synced ${res.syncedCount} memory updates`
            : 'No updates synced yet',
        description:
          res.remainingCount > 0
            ? `${res.remainingCount} still pending.`
            : 'All queued updates are now synced.',
        variant: res.remainingCount === 0 ? 'success' : 'default',
      });
      await loadHealth();
    } catch (err) {
      showToast({
        title: 'Retry sync failed',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsRetryingSync(false);
    }
  };

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (authState !== 'authenticated') {
    return (
      <div className="mx-auto w-full max-w-lg space-y-6 px-4 pb-24 pt-6 sm:px-6 md:max-w-3xl md:pb-12 lg:max-w-[1200px]">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#fff6d2]">
      <header className="sticky top-8 z-30 border-b border-black/15 bg-[#fff6d2]/95 backdrop-blur">
        <div className="mx-auto flex min-h-[64px] w-full max-w-lg items-center justify-between gap-3 px-4 py-2.5 sm:px-6 md:max-w-3xl lg:max-w-[1200px]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[1.5px] border-black bg-[#ffd801] text-black">
              <Store className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-extrabold tracking-tight text-black">
                {shop?.name ?? 'TabSync Shop'}
              </p>
              <p className="truncate text-xs font-medium text-[#666664]">
                Owner Khata
              </p>
            </div>
          </div>

          <nav
            aria-label="Owner desktop navigation"
            className="hidden items-center gap-2 md:flex"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-2 rounded-full border-[1.5px] px-5 py-2 text-sm font-bold transition-colors',
                    isActive
                      ? 'border-black bg-[#ffd801] text-black'
                      : 'border-transparent text-black hover:border-black',
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoggingOut}
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{isLoggingOut ? 'Signing out…' : 'Sign Out'}</span>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg space-y-6 px-4 pb-24 pt-6 sm:px-6 md:max-w-3xl md:pb-12 lg:max-w-[1200px]">
        <MemoryOfflineBanner
          memoryOnline={health.memoryOnline}
          pendingSyncCount={health.pendingSyncCount}
          isRetrying={isRetryingSync}
          onRetrySync={() => void handleRetrySync()}
        />
        {children}
      </main>

      <OwnerBottomNav />
    </div>
  );
}
