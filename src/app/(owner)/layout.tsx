'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import type { HealthResponse, OwnerSessionResponse, RetrySyncResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../_components/api-client';
import { MemoryOfflineBanner } from '../_components/global/MemoryOfflineBanner';
import { OwnerBottomNav } from '../_components/global/OwnerBottomNav';
import { useToast } from '../_components/global/ToastProvider';
import { Button } from '../_components/ui/button';
import { Skeleton } from '../_components/ui/skeleton';
import { cn } from '../_components/ui/utils';

const DESKTOP_NAV_ITEMS = [
  { href: '/today', label: 'Dashboard' },
  { href: '/customers', label: 'Ledger' },
  { href: '/catalog', label: 'Catalogue' },
  { href: '/memory', label: 'Memory' },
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
    <div className="min-h-dvh bg-white">
      <header className="sticky top-7 z-30 border-b border-[#e2e8f0] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/today"
            className="flex min-w-0 items-center gap-3 rounded-[12px] py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0c2764]"
          >
            <svg
              width="38"
              height="38"
              viewBox="0 0 28 28"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0 drop-shadow-xs"
            >
              <path
                d="M14 3C7.92487 3 3 7.92487 3 14C3 20.0751 7.92487 25 14 25C17.8557 25 21.2478 23.0169 23.2087 20.017"
                stroke="#0c2764"
                strokeWidth="3.4"
                strokeLinecap="round"
              />
              <path
                d="M23.2087 7.98301C21.2478 4.98313 17.8557 3 14 3"
                stroke="#94a3b8"
                strokeWidth="3.4"
                strokeLinecap="round"
              />
              <circle cx="14" cy="14" r="3.4" fill="#0c2764" />
            </svg>
            <span className="truncate font-display text-2xl tracking-[-0.02em] text-[#0c2764] sm:text-[26px]">
              TabSync
            </span>
            {shop?.name ? (
              <span className="hidden truncate text-sm font-normal text-[#62748e] lg:inline">
                · {shop.name}
              </span>
            ) : null}
          </Link>

          <nav
            aria-label="Owner desktop navigation"
            className="hidden h-full items-center gap-7 md:flex"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'relative inline-flex h-16 items-center px-1 text-[15px] transition-colors',
                    isActive
                      ? 'font-semibold text-[#0c2764] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#0c2764]'
                      : 'font-medium text-[#45556c] hover:text-[#0f172b]',
                  )}
                >
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isLoggingOut}
              onClick={handleLogout}
              className="text-[#45556c] hover:text-[#0f172b]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{isLoggingOut ? 'Signing out…' : 'Sign Out'}</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] space-y-8 px-4 pb-24 pt-6 sm:px-6 md:pb-16 lg:px-8">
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
