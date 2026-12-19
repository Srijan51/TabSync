'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import type { OwnerSessionResponse } from '@/server/contracts';
import { apiRequest, ApiClientError } from '../api-client';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';

export type AuthModalMode = 'login' | 'register';

interface SignInModalProps {
  open: boolean;
  mode: AuthModalMode;
  onModeChange: (mode: AuthModalMode) => void;
  onOpenChange: (open: boolean) => void;
}

export function SignInModal({
  open,
  mode,
  onModeChange,
  onOpenChange,
}: SignInModalProps) {
  const router = useRouter();
  const [shopName, setShopName] = useState('');
  const [loginEmail, setLoginEmail] = useState('owner@tabsync.test');
  const [registerEmail, setRegisterEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isRegister = mode === 'register';

  const switchMode = (nextMode: AuthModalMode) => {
    setErrorMessage(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    onModeChange(nextMode);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setErrorMessage(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);

    if (isRegister) {
      if (shopName.trim().length < 2) {
        setErrorMessage('Shop name must be at least 2 characters.');
        return;
      }
      if (password.length < 8) {
        setErrorMessage('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);

    try {
      if (isRegister) {
        await apiRequest<OwnerSessionResponse>('/api/owner/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            shopName: shopName.trim(),
            email: registerEmail.trim(),
            password,
            confirmPassword,
          }),
        });
      } else {
        await apiRequest<OwnerSessionResponse>('/api/owner/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: loginEmail.trim(),
            password,
          }),
        });
      }
      onOpenChange(false);
      router.replace('/today');
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(
          isRegister
            ? 'Unable to create your shop account right now. Please try again.'
            : 'Unable to sign in right now. Please try again.',
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader className="mb-5 pr-8">
          <DialogTitle>
            {isRegister ? 'Create your shop ledger' : 'Sign in to your ledger'}
          </DialogTitle>
          <DialogDescription>
            {isRegister
              ? 'Open a fresh store workspace to add catalogue items, customers, and daily orders.'
              : 'Manage today’s deliveries, pending dues, and shop catalogue.'}
          </DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <div
            role="alert"
            className="mb-5 rounded-[12px] border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-sm font-medium text-[#991b1b]"
          >
            {errorMessage}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isRegister ? (
            <div className="space-y-2">
              <label
                htmlFor="shop-name"
                className="block text-sm font-medium text-[#0f172b]"
              >
                Shop Name
              </label>
              <Input
                id="shop-name"
                type="text"
                required
                maxLength={120}
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="e.g. Maa Tara Kirana Store"
              />
            </div>
          ) : null}

          <div className="space-y-2">
            <label
              htmlFor="owner-email"
              className="block text-sm font-medium text-[#0f172b]"
            >
              Email
            </label>
            <Input
              id="owner-email"
              type="email"
              required
              autoComplete="email"
              value={isRegister ? registerEmail : loginEmail}
              onChange={(e) =>
                isRegister
                  ? setRegisterEmail(e.target.value)
                  : setLoginEmail(e.target.value)
              }
              placeholder={
                isRegister ? 'owner@yourshop.com' : 'owner@tabsync.test'
              }
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="owner-password"
              className="block text-sm font-medium text-[#0f172b]"
            >
              Password
            </label>
            <div className="relative">
              <Input
                id="owner-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={isRegister ? 8 : 1}
                autoComplete={
                  isRegister ? 'new-password' : 'current-password'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  isRegister
                    ? 'Create a password (min 8 chars)'
                    : 'Enter shop password'
                }
                className="pr-12"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-[12px] text-[#62748e] transition-colors hover:text-[#0f172b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0c2764]"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {isRegister ? (
            <div className="space-y-2">
              <label
                htmlFor="owner-confirm-password"
                className="block text-sm font-medium text-[#0f172b]"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Input
                  id="owner-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="pr-12"
                />
                <button
                  type="button"
                  aria-label={
                    showConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                  aria-pressed={showConfirmPassword}
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-[12px] text-[#62748e] transition-colors hover:text-[#0f172b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0c2764]"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          ) : null}

          <Button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 w-full"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>
                  {isRegister ? 'Creating account…' : 'Signing in…'}
                </span>
              </>
            ) : (
              <span>{isRegister ? 'Create Account' : 'Sign In'}</span>
            )}
          </Button>
        </form>

        <div className="mt-5 border-t border-[#e2e8f0] pt-4 text-center text-sm text-[#45556c]">
          {isRegister ? (
            <>
              Already have a shop account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="cursor-pointer font-semibold text-[#0c2764] hover:underline"
              >
                Sign in
              </button>
            </>
          ) : (
            <>
              Don&apos;t have a shop account yet?{' '}
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="cursor-pointer font-semibold text-[#0c2764] hover:underline"
              >
                Get started
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
