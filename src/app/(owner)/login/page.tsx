'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpenCheck, Eye, EyeOff, Loader2 } from 'lucide-react';
import type { OwnerSessionResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../../_components/api-client';
import { Button } from '../../_components/ui/button';
import { Input } from '../../_components/ui/input';

export default function OwnerLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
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
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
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
      setIsSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-32px)] max-w-lg flex-col justify-center px-4 py-10">
      <div className="rounded-[20px] border-[1.5px] border-black bg-white p-8">
        <div className="mb-7 flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-black bg-[#ffd801] text-black">
            <BookOpenCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-black">
              TabSync Digital Khata
            </h1>
            <p className="text-sm text-[#666664]">
              Sign in to manage today&apos;s orders and dues
            </p>
          </div>
        </div>

        {errorState ? (
          <div
            role="alert"
            className="mb-5 rounded-[16px] border-[1.5px] border-black bg-[#fff6d2] p-3.5 text-black"
          >
            <p className="text-sm font-bold">{errorState.message}</p>
            {errorState.requestId ? (
              <p className="mt-1 font-mono text-xs text-[#666664]">
                Ref: {errorState.requestId}
              </p>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="owner-email"
              className="block text-sm font-bold text-black"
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
              className="block text-sm font-bold text-black"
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
                className="absolute right-0 flex min-h-[48px] min-w-[48px] items-center justify-center rounded-r-[16px] text-[#666664] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black disabled:opacity-50"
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
    </main>
  );
}
