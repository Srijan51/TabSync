'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CalendarClock,
  ChevronRight,
  Package,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { CustomerSummaryDto } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { SafeErrorCard } from '../../_components/global/SafeErrorCard';
import { StillLearningIndicator } from '../../_components/global/StillLearningIndicator';
import { useToast } from '../../_components/global/ToastProvider';
import { AddCustomerSheet } from '../../_components/ledger/AddCustomerSheet';
import { MoneyDisplay } from '../../_components/ledger/MoneyDisplay';
import { Badge } from '../../_components/ui/badge';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';
import { Skeleton } from '../../_components/ui/skeleton';

export default function CustomersLedgerListPage() {
  const { showToast } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [customers, setCustomers] = useState<CustomerSummaryDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);
  const [addSheetOpen, setAddSheetOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchCustomers = useCallback(
    async (query: string) => {
      if (customers.length === 0) {
        setIsLoading(true);
      }
      setErrorState(null);
      try {
        const qs = query ? `?search=${encodeURIComponent(query)}` : '';
        const res = await apiRequest<{
          ok: true;
          customers: CustomerSummaryDto[];
        }>(`/api/owner/customers${qs}`);
        setCustomers(res.customers);
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Could not load your customer ledger.';
        const requestId =
          err instanceof ApiClientError ? err.requestId : undefined;
        if (customers.length > 0) {
          showToast({
            title: 'Could not refresh ledger',
            description: message,
            requestId: requestId ?? undefined,
            variant: 'error',
          });
        } else {
          setErrorState({ message, requestId });
        }
      } finally {
        setIsLoading(false);
      }
    },
    [customers.length, showToast],
  );

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const qs = debouncedQuery
          ? `?search=${encodeURIComponent(debouncedQuery)}`
          : '';
        const res = await apiRequest<{
          ok: true;
          customers: CustomerSummaryDto[];
        }>(`/api/owner/customers${qs}`);
        if (active) {
          setCustomers(res.customers);
          setErrorState(null);
        }
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiClientError) {
          setErrorState({
            message: err.message,
            requestId: err.requestId,
          });
        } else {
          setErrorState({
            message: 'Could not load your customer ledger.',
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
  }, [debouncedQuery]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-black pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-black sm:text-3xl">
            Customer Khata
          </h1>
          <p className="text-sm text-[#666664]">
            Sorted by highest pending due first
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setAddSheetOpen(true)}
          className="w-full sm:w-auto"
        >
          <UserPlus className="h-5 w-5" aria-hidden="true" />
          <span>+ Add Regular</span>
        </Button>
      </div>

      {/* Search Bar */}
      <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-4 h-5 w-5 text-[#666664]"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchInput}
            onChange={(e) => {
              setIsLoading(true);
              setSearchInput(e.target.value);
            }}
            placeholder="Search by customer name or phone…"
            className="pl-12 pr-12"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setIsLoading(true);
                setSearchInput('');
              }}
              className="absolute right-1.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-black hover:bg-[#fff6d2]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-20 w-full" />
          ))}
        </div>
      ) : errorState ? (
        <SafeErrorCard
          message={errorState.message}
          requestId={errorState.requestId}
          onRetry={() => void fetchCustomers(debouncedQuery)}
        />
      ) : customers.length === 0 ? (
        debouncedQuery ? (
          <div className="rounded-[20px] border border-black bg-white p-8 text-center">
            <p className="font-display text-lg font-bold text-black">
              No customer matching &lsquo;{debouncedQuery}&rsquo;.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsLoading(true);
                setSearchInput('');
              }}
              className="mt-4"
            >
              Clear Search
            </Button>
          </div>
        ) : (
          <div className="rounded-[20px] border-[1.5px] border-dashed border-black bg-white p-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-black bg-[#ffd801] text-black">
              <Users className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="font-display text-lg font-bold text-black">
              Your digital ledger is empty.
            </p>
            <p className="mt-1 text-sm text-[#666664]">
              Add your first regular from your paper diary in 10 seconds.
            </p>
            <Button
              type="button"
              onClick={() => setAddSheetOpen(true)}
              className="mt-5 w-full sm:w-auto"
            >
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              <span>+ Add Regular</span>
            </Button>
          </div>
        )
      ) : (
        <div className="divide-y divide-[#cccbc7] overflow-hidden rounded-[20px] border border-black bg-white">
          {customers.map((customer) => (
            <Link
              key={customer.id}
              href={`/customers/${customer.id}`}
              className="group flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[#fff6d2]/50 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="truncate font-display text-lg font-extrabold text-black group-hover:underline">
                      {customer.name}
                    </h2>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-[#666664] group-hover:text-black"
                      aria-hidden="true"
                    />
                  </div>
                  <span className="font-mono text-sm text-[#666664] tabular-nums">
                    {customer.phone}
                  </span>
                </div>

                {(customer.pendingDeliveriesCount > 0 ||
                  customer.nextPromiseDate ||
                  customer.memoryLearningUntil) ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {customer.pendingDeliveriesCount > 0 ? (
                      <Badge variant="default">
                        <Package className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {customer.pendingDeliveriesCount}{' '}
                          {customer.pendingDeliveriesCount === 1
                            ? 'delivery'
                            : 'deliveries'}
                        </span>
                      </Badge>
                    ) : null}
                    {customer.nextPromiseDate ? (
                      <Badge variant="warning">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Promise: {customer.nextPromiseDate}</span>
                      </Badge>
                    ) : null}
                    <StillLearningIndicator
                      memoryLearningUntil={customer.memoryLearningUntil}
                    />
                  </div>
                ) : null}
              </div>

              <div className="shrink-0 sm:text-right">
                <MoneyDisplay paise={customer.balancePaise} size="md" />
              </div>
            </Link>
          ))}
        </div>
      )}

      <AddCustomerSheet
        open={addSheetOpen}
        onOpenChange={setAddSheetOpen}
        onCreated={() => {
          void fetchCustomers(debouncedQuery);
        }}
      />
    </div>
  );
}
