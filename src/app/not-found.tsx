import Image from 'next/image';
import Link from 'next/link';
import { Button } from './_components/ui/button';

export default function NotFound() {
  return (
    <div className="min-h-dvh bg-white text-[#1c1b19]">
      <header className="border-b border-[#e6e2da] bg-white">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/today"
            className="flex items-center gap-3 rounded-[12px] py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1c1b19]"
          >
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
          </Link>

          <Link
            href="/login"
            className="text-sm font-medium text-[#4f4c47] transition-colors hover:text-[#1c1b19]"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-100px)] max-w-[1200px] items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid w-full max-w-4xl grid-cols-1 items-center gap-10 rounded-[20px] border border-[#e6e2da] bg-[#f7f5f0] p-8 sm:p-12 md:grid-cols-12">
          <div className="space-y-4 text-center md:col-span-7 md:text-left">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#76726b]">
              ERROR · 404
            </p>
            <p className="font-display text-6xl font-extrabold tracking-[-0.03em] text-[#1c1b19] tabular-nums sm:text-7xl">
              404
            </p>
            <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-[#1c1b19] sm:text-3xl">
              This ledger page doesn&apos;t exist
            </h1>
            <p className="text-sm leading-relaxed text-[#4f4c47] sm:text-base">
              The link may have been rotated, revoked, or typed incorrectly. Head
              back to your shop dashboard or sign in to continue.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2 md:justify-start">
              <Button asChild>
                <Link href="/today">Go to Dashboard</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/login">Back to Home</Link>
              </Button>
            </div>
          </div>

          <div className="flex justify-center md:col-span-5">
            <Image
              src="/illustrations/ledger-inspector.jpg"
              alt=""
              width={360}
              height={360}
              loading="eager"
              className="h-52 w-auto select-none mix-blend-multiply sm:h-64"
            />
          </div>
        </div>
      </main>
    </div>
  );
}
