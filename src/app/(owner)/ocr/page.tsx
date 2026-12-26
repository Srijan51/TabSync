'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import {
  Camera,
  Check,
  Copy,
  FileCheck2,
  Loader2,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  OcrCommitEntry,
  OcrCommitResponse,
  OcrCommitResultItemDto,
  OcrExtractResponse,
  OcrImageInput,
} from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { useToast } from '../../_components/global/ToastProvider';
import { formatPaiseToRupees } from '../../_components/ledger/MoneyDisplay';
import {
  buildCommitPayloadFromRows,
  buildEditableRowsFromExtracted,
  OcrConfirmDialog,
  type OcrConfirmDraftRow,
} from '../../_components/ocr/OcrConfirmDialog';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';

interface PreparedPhoto {
  id: string;
  fileName: string;
  previewUrl: string;
  payload: OcrImageInput;
}

const MAX_PHOTOS = 5;
const MAX_DIMENSION = 1800;

async function prepareImageForUpload(file: File): Promise<PreparedPhoto> {
  const id = `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const compressed = await new Promise<{
    url: string;
    mimeType: OcrImageInput['mimeType'];
  }>((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const scale = Math.min(
        1,
        MAX_DIMENSION / Math.max(img.width, img.height),
      );
      if (scale >= 1 && file.size <= 1_800_000) {
        const rawMime = file.type;
        const safeMime: OcrImageInput['mimeType'] =
          rawMime === 'image/png' ||
          rawMime === 'image/webp' ||
          rawMime === 'image/heic' ||
          rawMime === 'image/heif'
            ? rawMime
            : 'image/jpeg';
        resolve({ url: dataUrl, mimeType: safeMime });
        return;
      }

      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ url: dataUrl, mimeType: 'image/jpeg' });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve({
        url: canvas.toDataURL('image/jpeg', 0.86),
        mimeType: 'image/jpeg',
      });
    };
    img.onerror = () => resolve({ url: dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });

  const base64Data = compressed.url.includes(',')
    ? (compressed.url.split(',')[1] ?? '')
    : compressed.url;

  return {
    id,
    fileName: file.name,
    previewUrl: compressed.url,
    payload: {
      mimeType: compressed.mimeType,
      base64Data,
      fileName: file.name,
    },
  };
}

export default function KhataOcrPage() {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [hint, setHint] = useState('');
  const [autoSaveVerified, setAutoSaveVerified] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const [extractResult, setExtractResult] = useState<OcrExtractResponse | null>(
    null,
  );
  const [editableRows, setEditableRows] = useState<OcrConfirmDraftRow[]>([]);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [committedResults, setCommittedResults] = useState<
    OcrCommitResultItemDto[] | null
  >(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const commitEntries = async (
    entries: OcrCommitEntry[],
    autoTriggered = false,
  ) => {
    setIsCommitting(true);
    setCommitError(null);

    try {
      const res = await apiRequest<OcrCommitResponse>('/api/owner/ocr/commit', {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });

      setIsConfirmOpen(false);
      setCommittedResults(res.results);
      setExtractResult(null);
      setEditableRows([]);
      setPhotos([]);
      setHint('');

      const promiseNote =
        res.promisesCreatedCount > 0
          ? ` · ${res.promisesCreatedCount} payment promise${res.promisesCreatedCount === 1 ? '' : 's'} scheduled`
          : '';

      showToast({
        title: autoTriggered
          ? `Auto-verified & saved ${res.createdCount + res.updatedCount} entries`
          : `Saved ${res.createdCount} new, ${res.updatedCount} updated`,
        description: `Ledger, catalogue orders${promiseNote}, and Geniffy memory updated.`,
        variant: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Could not save entries. Please review and try again.';
      setCommitError(msg);
      if (autoTriggered) {
        setIsConfirmOpen(true);
      }
    } finally {
      setIsCommitting(false);
    }
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) {
      return;
    }

    setScanError(null);
    const remainingSlots = MAX_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      setScanError(`You can upload up to ${MAX_PHOTOS} khata photos per scan.`);
      return;
    }

    const chosen = files.slice(0, remainingSlots);
    try {
      const prepared = await Promise.all(chosen.map(prepareImageForUpload));
      setPhotos((prev) => [...prev, ...prepared]);
    } catch {
      setScanError('Could not read one of the selected image files.');
    }
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  };

  const handleScanPhotos = async () => {
    if (photos.length === 0 || isScanning) {
      return;
    }

    setIsScanning(true);
    setScanError(null);
    setCommitError(null);
    setCommittedResults(null);

    try {
      const res = await apiRequest<OcrExtractResponse>('/api/owner/ocr/extract', {
        method: 'POST',
        body: JSON.stringify({
          images: photos.map((p) => p.payload),
          ...(hint.trim() ? { hint: hint.trim() } : {}),
        }),
      });

      setExtractResult(res);
      if (res.entries.length === 0) {
        showToast({
          title: 'No customer entries found',
          description:
            'Try a closer, well-lit photo of the khata page or add a short note.',
          variant: 'default',
        });
        return;
      }

      const nextRows = buildEditableRowsFromExtracted(res.entries);
      setEditableRows(nextRows);

      // Automate end-to-end workflow if all entries passed customer & catalogue verification
      const allAutoApprovable =
        autoSaveVerified &&
        res.entries.length > 0 &&
        res.autoApprovableCount === res.entries.length;

      if (allAutoApprovable) {
        await commitEntries(buildCommitPayloadFromRows(nextRows), true);
        return;
      }

      setIsConfirmOpen(true);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not scan khata photos right now. Please try again.';
      setScanError(message);
    } finally {
      setIsScanning(false);
    }
  };

  const handleAutoApplyVerifiedOnly = async () => {
    if (isCommitting || editableRows.length === 0) {
      return;
    }
    const verifiedRows = editableRows.filter((r) => r.autoApprovable);
    const remainingRows = editableRows.filter((r) => !r.autoApprovable);
    if (verifiedRows.length === 0) {
      setIsConfirmOpen(true);
      return;
    }

    setIsCommitting(true);
    setCommitError(null);
    try {
      const res = await apiRequest<OcrCommitResponse>('/api/owner/ocr/commit', {
        method: 'POST',
        body: JSON.stringify({
          entries: buildCommitPayloadFromRows(verifiedRows),
        }),
      });

      setCommittedResults((prev) => [...(prev ?? []), ...res.results]);
      setEditableRows(remainingRows);

      showToast({
        title: `Auto-saved ${verifiedRows.length} verified ${verifiedRows.length === 1 ? 'entry' : 'entries'}`,
        description:
          remainingRows.length > 0
            ? `${remainingRows.length} uncertain ${remainingRows.length === 1 ? 'entry' : 'entries'} left for confirmation.`
            : 'All entries saved to Khata & Geniffy memory.',
        variant: 'success',
      });

      if (remainingRows.length > 0) {
        setIsConfirmOpen(true);
      } else {
        setExtractResult(null);
        setPhotos([]);
        setHint('');
      }
    } catch (err) {
      setCommitError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not save verified entries. Please confirm manually.',
      );
      setIsConfirmOpen(true);
    } finally {
      setIsCommitting(false);
    }
  };

  const handleCopyMagicLink = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      showToast({
        title: 'Copy manually',
        description: url,
      });
    }
  };

  const verifiedRowCount = editableRows.filter((r) => r.autoApprovable).length;

  return (
    <div className="space-y-8">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-[#1c1b19] sm:text-5xl">
          Khata Photo OCR
        </h1>
        <p className="mt-3 text-base text-[#4f4c47]">
          Upload physical diary or khata pages to extract customers, verify catalogue prices, and sync Geniffy memory.
        </p>
      </div>

      <div className="flex items-center justify-end gap-4 text-sm font-medium">
        <Link href="/customers" className="text-[#1b6354] hover:underline">
          View Ledger
        </Link>
        <Link
          href="/memory"
          className="text-[#4f4c47] hover:text-[#1c1b19] hover:underline"
        >
          Inspect Memory
        </Link>
      </div>

      {/* Upload & Scan Card */}
      <section className="space-y-5 rounded-[16px] border border-[#e6e2da] bg-[#f7f5f0] p-5 sm:p-6">
        <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[#d4cec3] bg-white px-4 py-8 text-center">
          <Camera className="h-7 w-7 text-[#76726b]" aria-hidden="true" />
          <p className="mt-3 text-base font-semibold text-[#1c1b19]">
            Upload physical diary or khata photos
          </p>
          <p className="mt-1 max-w-md text-xs text-[#76726b]">
            Recognizes shop customers, matches items against your live catalogue, checks handwritten totals, and updates Geniffy automatically.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
            multiple
            capture="environment"
            onChange={(e) => void handleFilesSelected(e)}
            className="sr-only"
            aria-label="Upload khata photos"
          />

          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={isScanning || photos.length >= MAX_PHOTOS}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Choose or Capture Photo</span>
            </Button>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1c1b19]">
          <input
            type="checkbox"
            checked={autoSaveVerified}
            onChange={(e) => setAutoSaveVerified(e.target.checked)}
            disabled={isScanning}
            className="h-4 w-4 rounded border-[#e6e2da] accent-[#1b6354]"
          />
          <Sparkles className="h-3.5 w-3.5 text-[#1b6354]" aria-hidden="true" />
          <span>
            Auto-save when all customers, catalogue totals &amp; details verify cleanly (otherwise open confirmation popup)
          </span>
        </label>

        {photos.length > 0 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
              {photos.map((photo) => (
                <div
                  key={photo.id}
                  className="relative overflow-hidden rounded-[12px] border border-[#e6e2da] bg-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.previewUrl}
                    alt={photo.fileName}
                    className="h-28 w-full object-cover"
                  />
                  <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                    <span className="truncate text-[11px] text-[#4f4c47]">
                      {photo.fileName}
                    </span>
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => handleRemovePhoto(photo.id)}
                      aria-label={`Remove ${photo.fileName}`}
                      className="cursor-pointer rounded p-1 text-[#76726b] hover:text-[#b33b2e] disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ocr-page-hint"
                className="block text-xs font-medium text-[#4f4c47]"
              >
                Optional Page Context (helps Gemini read shorthand)
              </label>
              <Input
                id="ocr-page-hint"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="e.g., Old udhaar page for regular morning milk customers"
                disabled={isScanning}
              />
            </div>

            {scanError ? (
              <div role="alert" className="text-sm font-medium text-[#b33b2e]">
                {scanError}
              </div>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="button"
                disabled={isScanning || isCommitting || photos.length === 0}
                onClick={() => void handleScanPhotos()}
              >
                {isScanning || isCommitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>
                      {isCommitting
                        ? 'Auto-saving Verified Entries…'
                        : 'Recognizing & Verifying…'}
                    </span>
                  </>
                ) : (
                  <>
                    <ScanText className="h-4 w-4" aria-hidden="true" />
                    <span>
                      Scan {photos.length} {photos.length === 1 ? 'Photo' : 'Photos'}
                    </span>
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : scanError ? (
          <div role="alert" className="text-sm font-medium text-[#b33b2e]">
            {scanError}
          </div>
        ) : null}
      </section>

      {/* Pending Scanned Preview List */}
      {extractResult && editableRows.length > 0 ? (
        <section className="space-y-4 rounded-[16px] border border-[#e6e2da] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg text-[#1c1b19]">
                Scanned Entries Pending Confirmation ({editableRows.length})
              </h2>
              <p className="text-xs text-[#76726b]">
                {extractResult.pageSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {verifiedRowCount > 0 && verifiedRowCount < editableRows.length ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCommitting}
                  onClick={() => void handleAutoApplyVerifiedOnly()}
                >
                  Auto-Save {verifiedRowCount} Verified
                </Button>
              ) : null}
              <Button type="button" onClick={() => setIsConfirmOpen(true)}>
                Review &amp; Confirm in Popup
              </Button>
            </div>
          </div>

          <div className="divide-y divide-[#e6e2da]">
            {editableRows.map((row) => (
              <div
                key={row.tempId}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#1c1b19]">
                      {row.name}
                    </span>
                    {row.phone ? (
                      <span className="text-xs text-[#76726b]">{row.phone}</span>
                    ) : null}
                    <span
                      className={`text-xs font-medium ${
                        row.autoApprovable
                          ? 'text-[#1b6354]'
                          : 'text-[#7d5714]'
                      }`}
                    >
                      · {row.autoApprovable ? 'Verified' : 'Needs check'}
                    </span>
                    {row.catalogVerificationNote ? (
                      <span className="text-xs text-[#4f4c47]">
                        · {row.catalogVerificationNote}
                      </span>
                    ) : null}
                  </div>
                  {row.itemsSummary || row.notes || row.promisedDate ? (
                    <p className="mt-0.5 truncate text-xs text-[#4f4c47]">
                      {[
                        row.itemsSummary,
                        row.promisedDate ? `Promise: ${row.promisedDate}` : null,
                        row.notes,
                      ]
                        .filter(Boolean)
                        .join(' — ')}
                    </p>
                  ) : null}
                </div>

                <div className="shrink-0 text-sm font-semibold tabular-nums">
                  {row.entryKind === 'note_only' ? (
                    <span className="text-[#76726b]">Note only</span>
                  ) : row.entryKind === 'payment' ? (
                    <span className="text-[#1b6354]">
                      Paid ₹{row.amountRupees || '0'}
                    </span>
                  ) : row.isAdvance ? (
                    <span className="text-[#1b6354]">
                      Advance ₹{row.amountRupees || '0'}
                    </span>
                  ) : (
                    <span className="text-[#1c1b19]">
                      Due ₹{row.amountRupees || '0'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Committed Results Summary */}
      {committedResults && committedResults.length > 0 ? (
        <section className="space-y-4 rounded-[16px] border border-[#e6e2da] bg-white p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[#1b6354]">
            <FileCheck2 className="h-5 w-5" aria-hidden="true" />
            <h2 className="font-display text-lg text-[#1c1b19]">
              Verified &amp; Synced to Khata + Geniffy Memory
            </h2>
          </div>

          <div className="divide-y divide-[#e6e2da]">
            {committedResults.map((res) => (
              <div
                key={`${res.tempId}-${res.customerId ?? res.customerName}`}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {res.customerId ? (
                      <Link
                        href={`/customers/${res.customerId}`}
                        className="font-semibold text-[#1c1b19] hover:underline"
                      >
                        {res.customerName}
                      </Link>
                    ) : (
                      <span className="font-semibold text-[#76726b]">
                        {res.customerName}
                      </span>
                    )}
                    <span
                      className={`text-xs font-medium ${
                        res.action === 'skipped'
                          ? 'text-[#76726b]'
                          : 'text-[#1b6354]'
                      }`}
                    >
                      · {res.action === 'created' ? 'Created' : res.action === 'updated' ? 'Updated' : 'Skipped'}
                    </span>
                    {res.catalogItemCount > 0 ? (
                      <span className="text-xs font-medium text-[#1b6354]">
                        · {res.catalogItemCount} catalogue {res.catalogItemCount === 1 ? 'item' : 'items'} linked
                      </span>
                    ) : null}
                    {res.promiseCreated ? (
                      <span className="text-xs font-medium text-[#7d5714]">
                        · Promise scheduled
                      </span>
                    ) : null}
                    {res.memorySyncStatus ? (
                      <span
                        className={`text-xs font-medium ${
                          res.memorySyncStatus === 'synced'
                            ? 'text-[#1b6354]'
                            : 'text-[#7d5714]'
                        }`}
                      >
                        · Memory: {res.memorySyncStatus}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {res.newBalancePaise !== null ? (
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        res.newBalancePaise < 0
                          ? 'text-[#1b6354]'
                          : 'text-[#1c1b19]'
                      }`}
                    >
                      Balance: {formatPaiseToRupees(res.newBalancePaise)}
                    </span>
                  ) : null}

                  {res.magicLinkUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyMagicLink(res.tempId, res.magicLinkUrl!)
                      }
                      className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#1b6354] hover:underline"
                    >
                      {copiedId === res.tempId ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy Magic Link</span>
                        </>
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <OcrConfirmDialog
        open={isConfirmOpen}
        onOpenChange={setIsConfirmOpen}
        pageSummary={extractResult?.pageSummary ?? 'Scanned khata entries'}
        rows={editableRows}
        onChangeRows={setEditableRows}
        existingCustomers={extractResult?.existingCustomers ?? []}
        isCommitting={isCommitting}
        commitError={commitError}
        onConfirmCommit={(entries) => commitEntries(entries, false)}
      />
    </div>
  );
}
