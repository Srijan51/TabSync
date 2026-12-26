'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, FileText } from 'lucide-react';
import type {
  ApiErrorResponse,
  CustomerExportPreviewResponse,
} from '@/server/contracts';
import { ApiClientError, apiRequest } from '../api-client';
import { useToast } from '../global/ToastProvider';
import { MoneyDisplay, formatPaiseToRupees } from '../ledger/MoneyDisplay';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';

function formatDate(value: string | null): string {
  if (!value) {
    return 'Date not available';
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
}

export function CustomerDataExportClient({ token }: { token: string }) {
  const { showToast } = useToast();
  const [preview, setPreview] =
    useState<CustomerExportPreviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [confirmationCode, setConfirmationCode] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [memoryId, setMemoryId] = useState('');
  const [correctionText, setCorrectionText] = useState('');
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const exportUrl = `/api/c/${encodeURIComponent(token)}/data-export`;

  const fetchPreview = useCallback(
    () => apiRequest<CustomerExportPreviewResponse>(exportUrl),
    [exportUrl],
  );

  const applyPreview = useCallback((result: CustomerExportPreviewResponse) => {
    setPreview(result);
    setMemoryId((current) =>
      result.memoryNotes.some((note) => String(note.memoryId) === current)
        ? current
        : String(result.memoryNotes[0]?.memoryId ?? ''),
    );
  }, []);

  const loadPreview = useCallback(async () => {
    setPageError(null);
    try {
      applyPreview(await fetchPreview());
    } catch (error) {
      setPageError(
        error instanceof ApiClientError
          ? error.message
          : 'Could not load your data preview. Please try again.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [applyPreview, fetchPreview]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        applyPreview(await fetchPreview());
      } catch (error) {
        if (active) {
          setPageError(
            error instanceof ApiClientError
              ? error.message
              : 'Could not load your data preview. Please try again.',
          );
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
  }, [applyPreview, fetchPreview]);

  const handleDownload = async () => {
    if (isDownloading || confirmationCode.length !== 6) {
      return;
    }
    setIsDownloading(true);
    setDownloadError(null);
    try {
      const response = await fetch(exportUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: confirmationCode }),
      });
      if (!response.ok) {
        let body: ApiErrorResponse | null = null;
        try {
          body = (await response.json()) as ApiErrorResponse;
        } catch {
          body = null;
        }
        throw new ApiClientError({
          message:
            body?.error?.message ??
            'Could not download your data. Please try again.',
          status: response.status,
          code: body?.error?.code ?? 'INTERNAL_ERROR',
          requestId:
            body?.error?.requestId ?? response.headers.get('x-request-id'),
        });
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const disposition = response.headers.get('content-disposition') ?? '';
      const filename =
        disposition.match(/filename="([^"]+)"/i)?.[1] ?? 'my-data.json';
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      sessionStorage.setItem(`tabsync-data-exported:${token}`, 'true');
      setDownloadOpen(false);
      setConfirmationCode('');
      showToast({
        title: 'Your data has been downloaded',
        description: 'Keep the file somewhere safe.',
        variant: 'success',
      });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : 'Could not download your data. Please try again.';
      setDownloadError(message);
      if (error instanceof ApiClientError && error.status === 401) {
        setConfirmationCode('');
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handleCorrectionSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!memoryId || !correctionText.trim() || isCorrecting) {
      return;
    }
    setIsCorrecting(true);
    setCorrectionError(null);
    try {
      const result = await apiRequest<{
        ok: true;
        memorySyncStatus: string;
        requestId: string;
      }>(`/api/c/${encodeURIComponent(token)}/memory/correct`, {
        method: 'POST',
        body: JSON.stringify({
          memoryId: Number(memoryId),
          correctionText: correctionText.trim(),
        }),
      });
      showToast({
        title: 'Memory correction saved',
        description:
          result.memorySyncStatus === 'pending'
            ? 'The correction will sync when memory is available.'
            : 'The updated memory will appear after it is processed.',
        requestId: result.requestId,
        variant: 'success',
      });
      setCorrectionText('');
      await loadPreview();
    } catch (error) {
      setCorrectionError(
        error instanceof ApiClientError
          ? error.message
          : 'Could not save the correction. Please try again.',
      );
    } finally {
      setIsCorrecting(false);
    }
  };

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-52 w-full" />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 pb-12 pt-6 sm:px-6">
      <Link
        href={`/c/${encodeURIComponent(token)}`}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#4f4c47] hover:text-[#1c1b19]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to your shop
      </Link>

      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-[#76726b]">
          Your data
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-[#1c1b19]">
          My data
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-[#4f4c47]">
          Preview and download the records this shop keeps for you. The export
          includes your profile, ledger history and available memory notes; it
          does not include internal workflow labels or owner-only override notes.
        </p>
      </header>

      {pageError ? (
        <section
          role="alert"
          className="space-y-3 rounded-[12px] border border-[#b33b2e]/30 bg-[#fdf3f2] p-4 text-sm text-[#1c1b19]"
        >
          <p>{pageError}</p>
          <Button type="button" variant="outline" onClick={() => void loadPreview()}>
            Retry
          </Button>
        </section>
      ) : preview ? (
        <>
          {preview.memoryStatus === 'partial' ? (
            <p className="rounded-[12px] border border-[#b87314]/30 bg-[#fef8ec] p-3 text-sm text-[#6b4c15]">
              {preview.memoryLearningInProgress
                ? 'Some recent entries are still being processed and may not appear yet.'
                : preview.memoryHistoryIncomplete
                  ? 'Some memory correction history could not be retrieved for this preview.'
                  : 'Some memory details are still being processed.'}
            </p>
          ) : null}
          {preview.largeExport ? (
            <p className="rounded-[12px] border border-[#b87314]/30 bg-[#fef8ec] p-3 text-sm text-[#6b4c15]">
              This is a large export and may take a little longer to prepare.
            </p>
          ) : null}
          {preview.memoryStatus === 'unavailable' ? (
            <p className="rounded-[12px] border border-[#b87314]/30 bg-[#fef8ec] p-3 text-sm text-[#6b4c15]">
              Memory notes are unavailable right now. You can still download the rest.
            </p>
          ) : null}

          <section className="space-y-4 rounded-[16px] border border-[#e6e2da] bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#1c1b19]">
                  Export preview for {preview.customerName}
                </h2>
                <p className="mt-1 text-sm text-[#76726b]">
                  Current balance from the shop ledger
                </p>
              </div>
              <MoneyDisplay paise={preview.balancePaise} size="md" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Orders', preview.counts.orders],
                ['Payments', preview.counts.payments],
                ['Promises', preview.counts.promises],
                ['Memory notes', preview.counts.memoryNotes],
              ].map(([label, count]) => (
                <div
                  key={label}
                  className="rounded-[12px] bg-[#f7f5f0] p-3"
                >
                  <p className="text-xs text-[#76726b]">{label}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-[#1c1b19]">
                    {count}
                  </p>
                </div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-[#1c1b19]">
                  Recent orders
                </h3>
                {preview.recentOrders.length === 0 ? (
                  <p className="text-sm text-[#76726b]">No orders yet.</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {preview.recentOrders.map((order, index) => (
                      <li
                        key={`${order.date}-${index}`}
                        className="flex justify-between gap-3"
                      >
                        <span>
                          {formatDate(order.date)} · {order.status}
                        </span>
                        <span className="font-medium tabular-nums">
                          {formatPaiseToRupees(order.totalPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold text-[#1c1b19]">
                  Recent payments
                </h3>
                {preview.recentPayments.length === 0 ? (
                  <p className="text-sm text-[#76726b]">No payments yet.</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {preview.recentPayments.map((payment, index) => (
                      <li
                        key={`${payment.date}-${index}`}
                        className="flex justify-between gap-3"
                      >
                        <span>
                          {formatDate(payment.date)} · {payment.status}
                        </span>
                        <span className="font-medium tabular-nums">
                          {formatPaiseToRupees(payment.amountPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <Button
              type="button"
              onClick={() => {
                setDownloadError(null);
                setDownloadOpen(true);
              }}
              className="w-full sm:w-auto"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download my data
            </Button>
          </section>

          <section className="space-y-4 rounded-[16px] border border-[#e6e2da] bg-white p-5">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#1c1b19]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[#1c1b19]">
                Memory notes
              </h2>
            </div>
            {preview.memoryNotes.length === 0 ? (
              <p className="text-sm text-[#76726b]">
                No memory notes are available to correct right now.
              </p>
            ) : (
              <>
                <ul className="space-y-2">
                  {preview.memoryNotes.map((note) => (
                    <li
                      key={note.memoryId}
                      className="rounded-[12px] bg-[#f7f5f0] p-3 text-sm"
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-[#76726b]">
                        <span>{formatDate(note.date)}</span>
                        <span>·</span>
                        <span>{note.source}</span>
                        {note.corrected ? (
                          <Badge variant="advance">Corrected</Badge>
                        ) : null}
                      </div>
                      <p className="whitespace-pre-wrap text-[#1c1b19]">
                        {note.text}
                      </p>
                    </li>
                  ))}
                </ul>
                {preview.memoryStatus !== 'unavailable' ? (
                  <form
                    onSubmit={handleCorrectionSubmit}
                    className="space-y-3 border-t border-[#e6e2da] pt-4"
                  >
                    <h3 className="text-sm font-semibold text-[#1c1b19]">
                      Correct a memory note
                    </h3>
                    <label className="block space-y-1.5 text-sm font-medium text-[#1c1b19]">
                      Note to correct
                      <select
                        value={memoryId}
                        onChange={(event) => setMemoryId(event.target.value)}
                        disabled={isCorrecting}
                        className="min-h-11 w-full rounded-[12px] border border-[#e6e2da] bg-white px-3 text-sm"
                      >
                        {preview.memoryNotes.map((note) => (
                          <option key={note.memoryId} value={note.memoryId}>
                            {note.text.slice(0, 100)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1.5 text-sm font-medium text-[#1c1b19]">
                      Correct version
                      <textarea
                        value={correctionText}
                        onChange={(event) =>
                          setCorrectionText(event.target.value)
                        }
                        rows={3}
                        maxLength={1000}
                        required
                        disabled={isCorrecting}
                        placeholder="Write what the shop should remember instead."
                        className="w-full rounded-[12px] border border-[#e6e2da] bg-white p-3 text-sm"
                      />
                    </label>
                    {correctionError ? (
                      <p role="alert" className="text-sm text-[#b33b2e]">
                        {correctionError}
                      </p>
                    ) : null}
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={
                        isCorrecting || !memoryId || !correctionText.trim()
                      }
                    >
                      {isCorrecting ? 'Saving…' : 'Save correction'}
                    </Button>
                  </form>
                ) : null}
              </>
            )}
          </section>

          <nav className="flex flex-wrap gap-4 border-t border-[#e6e2da] pt-4 text-sm">
            <Link
              href={`/c/${encodeURIComponent(token)}`}
              className="font-medium text-[#1c1b19] underline underline-offset-4"
            >
              Forget me
            </Link>
            <span className="text-[#76726b]">
              Use the Forget me control on your shop page; ledger bills and payments remain intact.
            </span>
          </nav>
        </>
      ) : null}

      <AlertDialog
        open={downloadOpen}
        onOpenChange={(open) => {
          setDownloadOpen(open);
          if (!open) {
            setConfirmationCode('');
            setDownloadError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Download a copy of your data?</AlertDialogTitle>
            <AlertDialogDescription>
              The file contains personal information. Keep it somewhere safe.
              Confirm your identity with the 6-digit test code.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="space-y-1.5 text-sm font-medium text-[#1c1b19]">
            Confirmation code
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={confirmationCode}
              onChange={(event) =>
                setConfirmationCode(event.target.value.replace(/\D/g, ''))
              }
              disabled={isDownloading}
              autoFocus
            />
          </label>
          {downloadError ? (
            <p role="alert" className="text-sm font-medium text-[#b33b2e]">
              {downloadError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDownloading}>
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              onClick={() => void handleDownload()}
              disabled={isDownloading || confirmationCode.length !== 6}
            >
              {isDownloading ? 'Preparing…' : 'Continue'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
