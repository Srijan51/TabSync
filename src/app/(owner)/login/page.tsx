'use client';

import { useState, type FormEvent } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import type { OwnerSessionResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';

export default function OwnerLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('owner@tabsync.test');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<{
    message: string;
    requestId?: string | null;
  } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setErrorState(null);

    try {
      await apiRequest<OwnerSessionResponse>('/api/owner/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      router.replace('/today');
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorState({
          message: err.message,
          requestId: err.requestId,
        });
      } else {
        setErrorState({
          message: 'Unable to sign in right now. Please try again.',
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-28px)] bg-white">
      {/* Minimal Open Collective-style Header */}
      <header className="border-b border-[#e2e8f0] bg-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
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
            <span className="font-display text-2xl tracking-[-0.02em] text-[#0c2764] sm:text-[26px]">
              TabSync
            </span>
          </div>

          <span className="text-sm font-medium text-[#62748e]">
            Neighbourhood Retail Ledger
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        {/* Centered Oversized Editorial Hero */}
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-[#0c2764] sm:text-6xl sm:leading-[1.08]">
            Collaborative
            <br />
            Shop Ledger
          </h1>
          <p className="mt-5 text-base leading-relaxed text-[#314158] sm:text-lg">
            Calm digital khata, bilingual shorthand order drafting, and transparent
            customer balances built for neighbourhood stores.
          </p>
        </div>

        {/* Asymmetric Split: Sign In Card + Watercolor Ledger Preview */}
        <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-7 shadow-[0_14px_34px_-12px_rgba(12,39,100,0.1)] sm:p-8 lg:col-span-5">
            <div className="mb-6">
              <h2 className="text-xl font-bold tracking-[-0.025em] text-[#0f172b]">
                Sign in to your ledger
              </h2>
              <p className="mt-1 text-sm text-[#62748e]">
                Manage today&apos;s deliveries, dues, and shop price list.
              </p>
            </div>

            {errorState ? (
              <div
                role="alert"
                className="mb-5 border-l-2 border-[#991b1b] pl-3 py-0.5 text-[#991b1b]"
              >
                <p className="text-sm font-medium">{errorState.message}</p>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="owner-email"
                  className="block text-sm font-medium text-[#0f172b]"
                >
                  Shop Email
                </label>
                <Input
                  id="owner-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@tabsync.test"
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="owner-password"
                  className="block text-sm font-medium text-[#0f172b]"
                >
                  Password
                </label>
                <div className="relative flex items-center">
                  <Input
                    id="owner-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    disabled={isSubmitting}
                    className="pr-12"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    disabled={isSubmitting}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-0 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-[12px] text-[#62748e] hover:text-[#0f172b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0c2764] disabled:opacity-50"
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-5 w-5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="mt-2 w-full"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <span>Sign In</span>
                )}
              </Button>
            </form>
          </div>

          {/* Editorial Ledger + Watercolor Illustration Showcase */}
          <div className="relative hidden lg:col-span-7 lg:block">
            <div className="relative flex items-center justify-end">
              {/* Sample Balance Summary Card */}
              <div className="relative z-10 w-full max-w-sm rounded-[16px] border border-[#e2e8f0] bg-white p-7 shadow-[0_20px_40px_-12px_rgba(12,39,100,0.12)]">
                <div className="divide-y divide-[#e2e8f0]">
                  <div className="pb-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#62748e]">
                      Live Khata Tracking
                    </p>
                    <p className="mt-1 text-3xl font-bold tracking-[-0.025em] text-[#0f172b] tabular-nums">
                      ₹12,480{' '}
                      <span className="text-base font-normal text-[#62748e]">
                        INR
                      </span>
                    </p>
                  </div>
                  <div className="py-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#62748e]">
                      Bilingual Order Parsing
                    </p>
                    <p className="mt-1 text-sm font-medium text-[#314158]">
                      English · বাংলা · Banglish shorthand drafted directly against your price list.
                    </p>
                  </div>
                  <div className="pt-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#62748e]">
                      Customer Self-Service
                    </p>
                    <p className="mt-1 text-sm font-medium text-[#314158]">
                      Zero-login Magic Links with full balance transparency.
                    </p>
                  </div>
                </div>
              </div>

              {/* Watercolor Illustration */}
              <div className="pointer-events-none -ml-10 w-64 shrink-0 select-none">
                <Image
                  src="/illustrations/ledger-inspector.jpg"
                  alt=""
                  width={400}
                  height={400}
                  className="h-auto w-full mix-blend-multiply"
                />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
