'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Download, Eraser, ShoppingBag } from 'lucide-react';
import type { CustomerMagicProfileResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { DestructiveConfirmDialog } from '../../_components/global/DestructiveConfirmDialog';
import { MemoryOfflineBanner } from '../../_components/global/MemoryOfflineBanner';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { StillLearningIndicator } from '../../_components/global/StillLearningIndicator';
import { useToast } from '../../_components/global/ToastProvider';
import {
  formatPaiseToRupees,
  MoneyDisplay,
} from '../../_components/ledger/MoneyDisplay';
import { ShorthandOrderComposer } from '../../_components/orders/ShorthandOrderComposer';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Skeleton } from '../../_components/ui/skeleton';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../_components/ui/tabs';

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function CustomerMagicLinkPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';
  const { showToast } = useToast();

  const [profile, setProfile] = useState<CustomerMagicProfileResponse | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    status?: number;
    requestId?: string | null;
  } | null>(null);
  const [forgetOpen, setForgetOpen] = useState(false);
  const [isForgetting, setIsForgetting] = useState(false);
  const [hasDownloadedCopy, setHasDownloadedCopy] = useState(false);
  const [skipDownloadAcknowledged, setSkipDownloadAcknowledged] =
    useState(false);

  const loadProfile = useCallback(async () => {
    if (!token) {
      return;
    }
    if (!profile) {
      setIsLoading(true);
    }
    setErrorState(null);
    try {
      const res = await apiRequest<CustomerMagicProfileResponse>(
        `/api/c/${encodeURIComponent(token)}/profile`,
      );
      setProfile(res);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not load your shop link right now.';
      const requestId =
        err instanceof ApiClientError ? err.requestId : undefined;
      if (profile) {
        showToast({
          title: 'Refresh failed',
          description: message,
          requestId: requestId ?? undefined,
          variant: 'error',
        });
      } else {
        setErrorState({
          message,
          status: err instanceof ApiClientError ? err.status : undefined,
          requestId,
        });
      }
    } finally {
      setIsLoading(false);
    }
  }, [token, profile, showToast]);

  useEffect(() => {
    if (!token) {
      return;
    }
    let active = true;
    const run = async () => {
      try {
        const res = await apiRequest<CustomerMagicProfileResponse>(
          `/api/c/${encodeURIComponent(token)}/profile`,
        );
        if (active) {
          setProfile(res);
          setErrorState(null);
        }
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiClientError) {
          setErrorState({
            message: err.message,
            status: err.status,
            requestId: err.requestId,
          });
        } else {
          setErrorState({
            message: 'Could not load your shop link right now.',
          });
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [token]);

  const handleForgetMe = async () => {
    if (isForgetting) {
      return;
    }
    setIsForgetting(true);
    try {
      const res = await apiRequest<{
        ok: true;
        message: string;
        requestId: string;
      }>(`/api/c/${encodeURIComponent(token)}/forget`, {
        method: 'POST',
        body: JSON.stringify({ confirmed: true }),
      });

      showToast({
        title: 'Your history has been forgotten',
        description: res.message,
        requestId: res.requestId,
        variant: 'success',
      });
      setForgetOpen(false);
      await loadProfile();
    } catch (err) {
      showToast({
        title: 'Could not erase memory',
        description:
          err instanceof ApiClientError ? err.message : 'Please try again.',
        requestId:
          err instanceof ApiClientError ? err.requestId ?? undefined : undefined,
        variant: 'error',
      });
    } finally {
      setIsForgetting(false);
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto w-full max-w-lg space-y-5 px-4 pb-12 pt-6 sm:px-6 md:max-w-3xl lg:max-w-[1200px]">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-52 w-full" />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </main>
    );
  }

  if (errorState?.status === 404) {
    return (
      <main className="mx-auto w-full max-w-lg px-4 py-8 sm:px-6">
        <SafeErrorCard
          title="Shop Link Not Found"
          message="This shop link is invalid or expired. Please ask your shopkeeper for your link."
        />
      </main>
    );
  }

  if (errorState || !profile) {
    return (
      <main className="mx-auto w-full max-w-lg px-4 py-8 sm:px-6">
        <SafeErrorCard
          message={errorState?.message ?? 'Could not load your shop link.'}
          requestId={errorState?.requestId}
          onRetry={() => void loadProfile()}
        />
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-white">
      {/* Minimal Top Bar */}
      <header className="border-b border-[#e6e2da] bg-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Image
              src="/android-chrome-192x192.png"
              alt=""
              width={44}
              height={44}
              aria-hidden="true"
              className="h-11 w-11 shrink-0 rounded-lg object-contain"
            />
            <span className="font-display text-2xl tracking-[-0.02em] text-[#1c1b19] sm:text-[26px]">
              TabSync
            </span>
          </div>

          <span className="text-sm font-medium text-[#76726b]">
            {profile.shopName}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] space-y-12 px-4 pb-16 pt-10 sm:px-6 lg:px-8">
        {/* Centered Editorial Greeting + Floating Balance Summary */}
        <section className="mx-auto max-w-4xl">
          <div className="text-center">
            <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-[#1c1b19] sm:text-5xl">
              Namaste, {profile.customerName}
            </h1>
            <p className="mt-3 text-base text-[#4f4c47]">
              Place a quick order in English, বাংলা, or Banglish, or pick directly from {profile.shopName}&apos;s price list.
            </p>
          </div>

          <div className="mt-8 flex flex-col items-center justify-center gap-6 sm:flex-row">
            <div className="w-full max-w-md rounded-[16px] border border-[#e6e2da] bg-white p-7 shadow-[0_16px_38px_-12px_rgba(28,27,25,0.08)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#76726b]">
                  Your Ledger Balance
                </span>
                <span className="text-xs font-medium text-[#76726b]">INR</span>
              </div>
              <div className="mt-2">
                <MoneyDisplay paise={profile.balancePaise} size="hero" />
              </div>
              <div className="mt-3">
                <StillLearningIndicator
                  memoryLearningUntil={profile.memoryLearningUntil}
                />
              </div>
            </div>

            <div className="hidden w-44 shrink-0 sm:block">
              <Image
                src="/illustrations/ledger-inspector.jpg"
                alt=""
                width={400}
                height={400}
                loading="eager"
                className="h-auto w-full select-none mix-blend-multiply"
              />
            </div>
          </div>
        </section>

        <MemoryOfflineBanner memoryOnline={profile.memoryOnline} />

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Order Composer */}
        <section className="space-y-3 lg:col-span-6">
          <h2 className="text-lg font-bold tracking-[-0.025em] text-[#1c1b19]">
            Place a New Order
          </h2>
          <ShorthandOrderComposer
            source="customer_magic_link"
            magicToken={token}
            exampleChips={[
              'same as last time',
              'আগের মতোই, আর ২ কেজি আটা',
              'ager moto + 1L sorsher tel',
              '2 kg atta, 1 kg masoor dal',
            ]}
            onOrderConfirmed={() => {
              void loadProfile();
            }}
          />
        </section>

        {/* Recent Orders & Payment History Tabs */}
        <section className="space-y-3 lg:col-span-6">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[#1c1b19]" aria-hidden="true" />
            <h2 className="text-lg font-bold tracking-[-0.025em] text-[#1c1b19]">
              Ledger History
            </h2>
          </div>

          <Tabs defaultValue="orders" className="w-full">
            <TabsList>
              <TabsTrigger value="orders">
                Orders ({profile.recentOrders.length})
              </TabsTrigger>
              <TabsTrigger value="payments">
                Payments ({profile.recentPayments.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="orders">
              {profile.recentOrders.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-[#e6e2da] bg-white p-8 text-center">
                  <p className="text-base font-semibold text-[#1c1b19]">
                    Welcome! Type what you need in English, বাংলা, or Banglish.
                  </p>
                  <p className="mt-1 text-sm text-[#76726b]">
                    Tap any example or write your items and confirm when ready.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#e6e2da] overflow-hidden rounded-[12px] border border-[#e6e2da] bg-white shadow-[0_10px_15px_-3px_rgba(28,27,25,0.06),0_4px_6px_-4px_rgba(28,27,25,0.05)]">
                  {profile.recentOrders.map((order) => (
                    <div
                      key={order.id}
                      className="space-y-3 p-6"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                order.status === 'delivered'
                                  ? 'advance'
                                  : order.status === 'cancelled'
                                    ? 'due'
                                    : 'default'
                              }
                            >
                              {order.status === 'needs_owner_approval'
                                ? 'Sent for confirmation'
                                : order.status}
                            </Badge>
                            <span className="text-xs text-[#76726b]">
                              {formatOrderDate(order.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm text-[#4f4c47]">
                            &ldquo;{order.rawInputText}&rdquo;
                          </p>
                        </div>
                        <MoneyDisplay
                          paise={order.totalPaise}
                          mode="neutral"
                          size="md"
                          showLabel={false}
                        />
                      </div>

                      <ul className="space-y-1 border-t border-[#e6e2da] pt-3 text-sm text-[#1c1b19]">
                        {order.items.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <span>
                              {item.quantity} {item.unit} {item.itemName}
                            </span>
                            <span className="tabular-nums text-[#76726b]">
                              {formatPaiseToRupees(item.lineTotalPaise)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="payments">
              {profile.recentPayments.length === 0 ? (
                <div className="rounded-[12px] border border-[#e6e2da] bg-white p-6 text-center text-sm text-[#76726b]">
                  No payments recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-[#e6e2da] overflow-hidden rounded-[12px] border border-[#e6e2da] bg-white shadow-[0_10px_15px_-3px_rgba(28,27,25,0.06),0_4px_6px_-4px_rgba(28,27,25,0.05)]">
                  {profile.recentPayments.map((payment) => (
                    <div
                      key={payment.id}
                      className="flex items-start justify-between gap-3 p-5"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={payment.isUndone ? 'due' : 'advance'}>
                            {payment.isUndone
                              ? 'Undone'
                              : payment.method.toUpperCase()}
                          </Badge>
                          <span className="text-xs text-[#76726b]">
                            {formatOrderDate(payment.recordedAt)}
                          </span>
                        </div>
                        {payment.note ? (
                          <p className="text-sm text-[#4f4c47]">{payment.note}</p>
                        ) : null}
                        {payment.isUndone && payment.undoneReason ? (
                          <p className="text-xs font-medium text-[#b33b2e]">
                            Reason: {payment.undoneReason}
                          </p>
                        ) : null}
                      </div>

                      <MoneyDisplay
                        paise={payment.amountPaise}
                        mode="neutral"
                        size="md"
                        showLabel={false}
                        className={payment.isUndone ? 'line-through opacity-50' : ''}
                      />
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </section>
      </div>

      {/* Privacy Footer: Forget Me */}
      <footer
        id="forget-me"
        className="border-t border-[#e6e2da] pt-6 text-center"
      >
        <p className="text-sm text-[#76726b]">
          Review or download your records, or clear your saved memory.
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button asChild type="button" variant="outline" size="sm">
            <Link href={`/c/${encodeURIComponent(token)}/my-data`}>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>My data</span>
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setHasDownloadedCopy(
                sessionStorage.getItem(`tabsync-data-exported:${token}`) ===
                  'true',
              );
              setSkipDownloadAcknowledged(false);
              setForgetOpen(true);
            }}
          >
            <Eraser className="h-4 w-4" aria-hidden="true" />
            <span>Forget me</span>
          </Button>
        </div>
      </footer>

      <DestructiveConfirmDialog
        open={forgetOpen}
        onOpenChange={(open) => {
          setForgetOpen(open);
          if (!open) {
            setSkipDownloadAcknowledged(false);
          }
        }}
        title="Forget your ordering history?"
        description="This permanently erases your personal preferences and ordering habits from shop memory. Your current pending balance and past bills with the shop stay intact."
        confirmLabel="Yes, Forget Me"
        cancelLabel="Cancel"
        isPending={isForgetting}
        confirmDisabled={!hasDownloadedCopy && !skipDownloadAcknowledged}
        extraContent={
          <div className="space-y-3 text-sm">
            <p>
              Want a copy first?{' '}
              <Link
                href={`/c/${encodeURIComponent(token)}/my-data`}
                className="font-semibold underline underline-offset-4"
              >
                Download my data
              </Link>
              .
            </p>
            {hasDownloadedCopy ? (
              <p className="text-[#4f4c47]">
                You downloaded a copy in this browser session.
              </p>
            ) : (
              <label className="flex items-start gap-2 text-[#4f4c47]">
                <input
                  type="checkbox"
                  checked={skipDownloadAcknowledged}
                  onChange={(event) =>
                    setSkipDownloadAcknowledged(event.target.checked)
                  }
                  disabled={isForgetting}
                  className="mt-1"
                />
                <span>I don&apos;t need a copy.</span>
              </label>
            )}
          </div>
        }
        onConfirm={handleForgetMe}
      />
      </main>
    </div>
  );
}
