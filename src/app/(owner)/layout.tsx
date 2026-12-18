'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Store } from 'lucide-react';
import type { HealthResponse, OwnerSessionResponse, RetrySyncResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../_components/api-client';
import { MemoryOfflineBanner } from '../_components/global/MemoryOfflineBanner';
import { OwnerBottomNav } from '../_components/global/OwnerBottomNav';
import { useToast } from '../_components/global/ToastProvider';
import { Button } from '../_components/ui/button';
import { Skeleton } from '../_components/ui/skeleton';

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
      <div className="mx-auto max-w-lg space-y-4 px-4 pb-24 pt-4">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#FAF8F5]">
      <header className="border-b border-[#E5E0D8] bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-900 text-white">
              <Store className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-bold text-stone-900">
                {shop?.name ?? 'TabSync Shop'}
              </p>
              <p className="truncate text-xs text-stone-500">
                Owner Khata
              </p>
            </div>
          </div>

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

      <main className="mx-auto max-w-lg space-y-4 px-4 pb-24 pt-3">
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
