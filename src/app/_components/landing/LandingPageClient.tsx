'use client';

import { useState, type ReactNode } from 'react';
import Image from 'next/image';
import { Check, Plus, Star } from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import { HeroTypewriter } from './HeroTypewriter';
import { SignInModal, type AuthModalMode } from './SignInModal';

const STORE_MARQUEE = [
  'BENGAL GROCERS',
  'NEW TOWN MART',
  'SHARMA TRADERS',
  'CORNER DAIRY',
  'GREEN LEAF BAKERY',
  'DAS PROVISIONS',
  'MAHAJAN KIRANA',
] as const;

const FAQ_ITEMS = [
  {
    q: 'How do my customers check their balance and place orders?',
    a: 'Every neighbour receives a permanent private magic link. Clicking it opens their live khata summary, pending deliveries, and shorthand order composer with zero app install or password required.',
  },
  {
    q: 'What languages does the bilingual shorthand composer understand?',
    a: 'Customers and store owners can write orders naturally in English, বাংলা (Bengali script), or Banglish phonetic spelling. TabSync matches every line directly against your active shop catalogue.',
  },
  {
    q: 'What happens if the AI translation service is temporarily offline?',
    a: 'Customers can always pick items directly from your live shop catalogue with exact authoritative unit prices, and any queued memory updates retry automatically once online.',
  },
  {
    q: 'Can I revoke a lost customer link or edit mistakes later?',
    a: 'Yes. From any customer ledger page, you can revoke and issue a fresh magic link in one click, undo an accidental payment record, or inspect full timestamped entry logs.',
  },
] as const;

function SectionEyebrow({ label }: { label: string }) {
  return (
    <p className="text-center font-mono text-xs uppercase tracking-[0.22em] text-[#62748e]">
      ### &nbsp; {label} &nbsp; ###
    </p>
  );
}

function FeatureSplitBlock({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-stretch gap-8 rounded-[20px] border border-[#e2e8f0] bg-[#f1f5f9] p-6 sm:p-10 lg:grid-cols-12 lg:p-12">
      <div className="flex flex-col justify-between gap-8 lg:col-span-5">
        <h3 className="font-display text-2xl font-bold leading-snug tracking-[-0.025em] text-[#0f172b] sm:text-3xl">
          {title}
        </h3>
        <p className="max-w-sm text-sm leading-relaxed text-[#314158] sm:text-base">
          {description}
        </p>
      </div>
      <div className="flex items-center justify-center lg:col-span-7">
        {children}
      </div>
    </div>
  );
}

export function LandingPageClient() {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  const openLoginModal = () => {
    setAuthModalMode('login');
    setIsAuthModalOpen(true);
  };

  const openRegisterModal = () => {
    setAuthModalMode('register');
    setIsAuthModalOpen(true);
  };

  const scrollToSection = (
    e: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ) => {
    e.preventDefault();
    const target = document.getElementById(sectionId);
    if (!target) return;
    const headerOffset = 88;
    const top =
      target.getBoundingClientRect().top + window.scrollY - headerOffset;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };

  return (
    <div className="min-h-dvh bg-white text-[#0f172b]">
      {/* Sticky Minimal Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-[#e2e8f0] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-20 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex cursor-pointer items-center gap-3 rounded-[12px] py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0c2764]"
          >
            <Image
              src="/android-chrome-192x192.png"
              alt=""
              width={48}
              height={48}
              aria-hidden="true"
              className="h-12 w-12 shrink-0 rounded-lg object-contain"
            />
            <span className="font-display text-2xl tracking-[-0.02em] text-[#0c2764] sm:text-[28px]">
              TabSync
            </span>
          </button>

          <nav
            aria-label="Landing sections"
            className="hidden items-center gap-8 text-[15px] font-medium text-[#0f172b] md:flex"
          >
            <a
              href="#orders"
              onClick={(e) => scrollToSection(e, 'orders')}
              className="transition-colors hover:text-[#0c2764]"
            >
              Shorthand
            </a>
            <a
              href="#ledger"
              onClick={(e) => scrollToSection(e, 'ledger')}
              className="transition-colors hover:text-[#0c2764]"
            >
              Daily Ledger
            </a>
            <a
              href="#portal"
              onClick={(e) => scrollToSection(e, 'portal')}
              className="transition-colors hover:text-[#0c2764]"
            >
              Magic Links
            </a>
            <a
              href="#faq"
              onClick={(e) => scrollToSection(e, 'faq')}
              className="transition-colors hover:text-[#0c2764]"
            >
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" size="default" onClick={openLoginModal}>
              Sign in
            </Button>
            <Button type="button" size="default" onClick={openRegisterModal}>
              Get started
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Full-Bleed Hero Banner using Background.webp */}
        <section className="relative flex min-h-[calc(100dvh-80px)] items-center justify-center overflow-hidden bg-[#0f172b]">
          <Image
            src="/illustrations/Background.webp"
            alt=""
            fill
            loading="eager"
            sizes="100vw"
            className="scale-[1.1] object-cover object-center brightness-[0.46] contrast-[1.14] saturate-[0.86]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-[#0f172b]/52 via-[#0c2764]/45 to-[#0f172b]/74"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(15,23,43,0.44)_0%,transparent_72%)]"
          />

          <div className="relative z-10 mx-auto max-w-4xl px-4 py-20 text-center sm:px-6">
            <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-[-0.025em] text-white sm:text-6xl lg:text-[72px]">
              <HeroTypewriter />
              <br />
              isn&apos;t your headache,
              <br />
              it&apos;s ours
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-white/90 sm:text-lg">
              Capture bilingual shorthand orders, manage daily deliveries, and keep every
              neighbourhood credit balance transparent, all in one place.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button
                type="button"
                size="lg"
                onClick={openRegisterModal}
                className="bg-white text-[#0c2764] shadow-[0_14px_34px_-10px_rgba(0,0,0,0.45)] hover:bg-[#f1f5f9]"
              >
                Get started
              </Button>
            </div>
          </div>
        </section>

        {/* Editorial Split Intro + Tilted Showcase Cards + Trust Marquee */}
        <section className="mx-auto max-w-[1200px] px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className="font-display text-4xl font-extrabold leading-[1.08] tracking-[-0.025em] text-[#0c2764] sm:text-5xl">
                Make time for what counts
              </h2>
              <p className="mt-5 text-base leading-relaxed text-[#314158]">
                You didn&apos;t open a neighbourhood store to spend nights reconciling
                torn paper slips. Keep every customer account crisp and up to date with
                TabSync.
              </p>
            </div>

            <div className="lg:col-span-7">
              <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-3">
                <div className="overflow-hidden rounded-[12px] border-4 border-white bg-white shadow-[0_14px_34px_-12px_rgba(12,39,100,0.16)] sm:-rotate-3">
                  <div className="relative h-48 w-full">
                    <Image
                      src="/illustrations/Background.webp"
                      alt=""
                      fill
                      sizes="(min-width: 640px) 220px, 100vw"
                      className="object-cover object-right brightness-95"
                    />
                  </div>
                  <div className="border-t border-[#e2e8f0] px-3 py-2 text-xs font-medium text-[#45556c]">
                    Clean audit trail
                  </div>
                </div>

                <div className="overflow-hidden rounded-[12px] border-4 border-white bg-white p-4 shadow-[0_18px_40px_-12px_rgba(12,39,100,0.18)] sm:rotate-1">
                  <div className="flex h-36 items-center justify-center">
                    <Image
                      src="/illustrations/ledger-inspector.jpg"
                      alt=""
                      width={260}
                      height={260}
                      className="h-32 w-auto select-none mix-blend-multiply"
                    />
                  </div>
                  <div className="mt-2 border-t border-[#e2e8f0] pt-2 text-center">
                    <span className="font-display text-lg font-bold text-[#0c2764] tabular-nums">
                      ₹12,XX0 DUE
                    </span>
                  </div>
                </div>

                <div
                  className="overflow-hidden rounded-[12px] border-4 border-white bg-[#edf3e8] bg-cover bg-center p-4 shadow-[0_14px_34px_-12px_rgba(12,39,100,0.16)] sm:-rotate-2"
                  style={{ backgroundImage: "url('/illustrations/sage-wash.jpg')" }}
                >
                  <div className="flex h-48 flex-col justify-between rounded-[12px] border border-[#e2e8f0] bg-white/95 p-3.5 text-left">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#62748e]">
                      Banglish Note
                    </span>
                    <p className="text-sm font-medium text-[#0f172b]">
                      &ldquo;২ কেজি চাল ar 1L dudh&rdquo;
                    </p>
                    <div className="flex items-center justify-between border-t border-[#e2e8f0] pt-2 text-xs text-[#45556c]">
                      <span>Matched</span>
                      <span className="font-display font-bold text-[#0c2764] tabular-nums">
                        ₹204
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-16 flex flex-wrap items-center justify-center gap-x-8 gap-y-4 border-t border-[#e2e8f0] pt-8 sm:justify-between">
            {STORE_MARQUEE.map((name) => (
              <span
                key={name}
                className="font-display text-xs tracking-[0.16em] text-[#62748e]/80 sm:text-sm"
              >
                {name}
              </span>
            ))}
          </div>
        </section>

        {/* Feature Cadence 1: Shorthand Orders & Reconciliation */}
        <section
          id="orders"
          className="mx-auto max-w-[1200px] space-y-10 px-4 py-16 sm:px-6 lg:px-8"
        >
          <div className="mx-auto max-w-2xl space-y-3 text-center">
            <SectionEyebrow label="SHORTHAND ORDERS" />
            <h2 className="font-display text-3xl font-extrabold tracking-[-0.025em] text-[#0c2764] sm:text-5xl sm:leading-[1.1]">
              Capture baskets &amp; deliveries together
            </h2>
          </div>

          <FeatureSplitBlock
            title="No typing friction required"
            description="Paste customer notes in English, বাংলা, or Banglish. TabSync drafts an exact rupee bill against your catalogue prices before you confirm."
          >
            <div className="w-full max-w-sm rounded-[16px] border border-[#e2e8f0] bg-white p-6 shadow-[0_14px_34px_-12px_rgba(12,39,100,0.1)]">
              <p className="font-display text-base font-bold text-[#0f172b]">
                Draft order · Ramesh
              </p>
              <div className="mt-4 space-y-2.5 text-sm text-[#314158]">
                <div className="flex items-center justify-between">
                  <span>Miniket Rice (2 kg)</span>
                  <span className="tabular-nums text-[#0f172b]">₹140.00</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Cow Milk (1 L)</span>
                  <span className="tabular-nums text-[#0f172b]">₹64.00</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Wheat Atta (5 kg)</span>
                  <span className="tabular-nums text-[#0f172b]">₹280.00</span>
                </div>
              </div>
              <div className="mt-5 flex items-baseline justify-between border-t border-[#e2e8f0] pt-4">
                <span className="text-xs font-medium uppercase tracking-wider text-[#62748e]">
                  Total
                </span>
                <span className="font-display text-2xl font-bold text-[#0c2764] tabular-nums">
                  ₹484.00
                </span>
              </div>
              <Button type="button" onClick={openLoginModal} className="mt-4 w-full">
                Confirm Order
              </Button>
            </div>
          </FeatureSplitBlock>

          <div id="ledger">
            <FeatureSplitBlock
              title="Automatic delivery matching"
              description="Tick off queued deliveries from your daily dashboard checklist and update each household balance in real time."
            >
              <div className="relative w-full max-w-sm space-y-3">
                <div className="flex items-center justify-between rounded-[16px] border border-[#e2e8f0] bg-white px-5 py-4 shadow-xs">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-[#62748e]">
                      Morning Queue
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-[#0f172b]">
                      Spice Up Provisions
                    </p>
                  </div>
                  <span className="font-display text-lg font-bold text-[#0f172b] tabular-nums">
                    ₹480
                  </span>
                </div>

                <div className="relative z-10 -my-5 mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#0c2764] text-white shadow-md">
                  <Check className="h-5 w-5" aria-hidden="true" />
                </div>

                <div className="flex items-center justify-between rounded-[16px] border border-[#e2e8f0] bg-white px-5 py-4 shadow-xs">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-[#065f46]">
                      Delivered &amp; Posted
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-[#0f172b]">
                      Spice Up Provisions
                    </p>
                  </div>
                  <span className="font-display text-lg font-bold text-[#0c2764] tabular-nums">
                    ₹480
                  </span>
                </div>
              </div>
            </FeatureSplitBlock>
          </div>

          <div className="flex justify-center pt-2">
            <Button type="button" variant="outline" onClick={openRegisterModal}>
              Learn more
            </Button>
          </div>
        </section>

        {/* Feature Cadence 2: Magic Links & Fast Settlements */}
        <section
          id="portal"
          className="mx-auto max-w-[1200px] space-y-10 px-4 py-16 sm:px-6 lg:px-8"
        >
          <div className="mx-auto max-w-2xl space-y-3 text-center">
            <SectionEyebrow label="MAGIC LINKS" />
            <h2 className="font-display text-3xl font-extrabold tracking-[-0.025em] text-[#0c2764] sm:text-5xl sm:leading-[1.1]">
              Send a link, settle dues faster
            </h2>
          </div>

          <FeatureSplitBlock
            title="Easy for you and your neighbours"
            description="Every regular shopper gets one private URL. They see accurate open balances, recent baskets, and promised pay dates — without installing an app."
          >
            <div className="w-full max-w-sm space-y-3">
              <div className="rounded-[16px] border border-[#e2e8f0] bg-white p-5 text-center shadow-[0_14px_34px_-12px_rgba(12,39,100,0.08)]">
                <p className="text-sm font-semibold text-[#0f172b]">
                  Your customer link is live
                </p>
                <p className="mt-2 font-display text-lg font-bold text-[#0c2764]">
                  tabsync.app/c/sharma-mart
                </p>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[#e2e8f0] bg-white px-4 py-3">
                <span className="text-xs font-medium text-[#314158] sm:text-sm">
                  Send WhatsApp payment reminder
                </span>
                <Button type="button" size="sm" onClick={openLoginModal}>
                  Remind
                </Button>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[#e2e8f0] bg-white px-4 py-3">
                <span className="text-xs font-medium text-[#314158] sm:text-sm">
                  Log cash or UPI collection
                </span>
                <Button type="button" size="sm" onClick={openLoginModal}>
                  Record
                </Button>
              </div>
            </div>
          </FeatureSplitBlock>

          <FeatureSplitBlock
            title="Transparent settlements"
            description="When a customer settles part or all of their tab, log the payment immediately and reverse mistakes with full audit history if needed."
          >
            <div className="relative flex w-full max-w-sm items-center justify-center py-6">
              <div className="w-full rounded-[16px] border border-[#e2e8f0] bg-white p-6 shadow-xs">
                <p className="text-xs font-medium text-[#62748e]">
                  Customer Settlement Feed
                </p>
                <div className="mt-4 space-y-3">
                  <div className="h-3 w-3/4 rounded bg-[#f1f5f9]" />
                  <div className="h-3 w-1/2 rounded bg-[#f1f5f9]" />
                  <div className="h-3 w-2/3 rounded bg-[#f1f5f9]" />
                </div>
              </div>
              <span className="absolute right-0 top-0 rounded-[12px] border border-[#e2e8f0] bg-white px-3.5 py-2 font-display text-lg font-bold text-[#0c2764] shadow-md tabular-nums">
                +₹500.00
              </span>
              <span className="absolute left-0 top-1/2 -translate-y-1/2 rounded-[12px] border border-[#e2e8f0] bg-white px-3.5 py-2 font-display text-lg font-bold text-[#0f172b] shadow-md tabular-nums">
                +₹192.50
              </span>
              <span className="absolute bottom-0 right-4 rounded-[12px] border border-[#e2e8f0] bg-white px-3.5 py-2 font-display text-lg font-bold text-[#065f46] shadow-md tabular-nums">
                +₹1,152.00
              </span>
            </div>
          </FeatureSplitBlock>
        </section>

        {/* Atmospheric Twin Testimonial Strip */}
        <section
          className="relative overflow-hidden border-y border-[#e2e8f0] bg-[#edf3e8] bg-cover bg-center py-20"
          style={{ backgroundImage: "url('/illustrations/sage-wash.jpg')" }}
        >
          <div className="mx-auto grid max-w-[1000px] grid-cols-1 gap-6 px-4 sm:grid-cols-2 sm:px-6 lg:px-8">
            {[
              {
                title: 'Zero lost slips',
                quote:
                  'Customers send grocery lists in Banglish over WhatsApp and we convert them straight into itemized khata entries before packing the bag.',
                author: 'Arunava D.',
              },
              {
                title: 'Calm evening tally',
                quote:
                  'Seeing overdue promises and today’s pending dues right at the top means our counter closes fifteen minutes faster every night.',
                author: 'Meera S.',
              },
            ].map((item) => (
              <div
                key={item.author}
                className="flex min-h-[260px] flex-col justify-between rounded-[16px] border border-[#e2e8f0] bg-white p-7 shadow-[0_14px_34px_-12px_rgba(12,39,100,0.1)]"
              >
                <div>
                  <div className="flex items-center gap-1 text-[#0c2764]" aria-hidden="true">
                    {Array.from({ length: 5 }).map((_, idx) => (
                      <Star key={idx} className="h-4 w-4 fill-[#0c2764]" />
                    ))}
                  </div>
                  <h3 className="mt-4 font-display text-xl font-bold text-[#0f172b]">
                    {item.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-[#45556c]">
                    {item.quote}
                  </p>
                </div>
                <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-[#62748e]">
                  {item.author}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Dotted-Edge Owner Story Banner */}
        <section className="mx-auto max-w-[1200px] px-4 py-20 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center overflow-hidden rounded-[20px] border border-[#e2e8f0] bg-[#f1f5f9] lg:grid-cols-12">
            <div className="border-t-[10px] border-dotted border-[#0c2764]/25 bg-white p-8 sm:p-12 lg:col-span-6">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#62748e]">
                OWNER STORIES
              </p>
              <h3 className="mt-4 font-display text-3xl font-bold tracking-[-0.025em] text-[#0c2764]">
                Clear numbers build lasting trust
              </h3>
              <div className="my-6 border-b border-dotted border-[#cbd5e1]" />
              <p className="text-base leading-relaxed text-[#314158]">
                &ldquo;When regulars open their magic link and recognize their usual items,
                exact rupee prices, and payment dates immediately, there is never an awkward
                conversation at the counter.&rdquo;
              </p>
              <p className="mt-6 font-mono text-xs uppercase tracking-[0.14em] text-[#45556c]">
                SUJOY CHATTERJEE · NEW TOWN PROVISION STORE
              </p>
            </div>
            <div className="flex items-center justify-center p-10 lg:col-span-6">
              <Image
                src="/illustrations/ledger-inspector.jpg"
                alt=""
                width={380}
                height={380}
                className="h-64 w-auto select-none mix-blend-multiply"
              />
            </div>
          </div>
        </section>

        {/* Dotted-Divider FAQ Accordion */}
        <section id="faq" className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <div className="space-y-2 border-t border-dotted border-[#cbd5e1]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={item.q} className="border-b border-dotted border-[#cbd5e1]">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left"
                  >
                    <span className="font-display text-base font-bold text-[#0f172b] sm:text-lg">
                      {item.q}
                    </span>
                    <Plus
                      className={cn(
                        'h-5 w-5 shrink-0 text-[#0c2764] transition-transform duration-300',
                        isOpen && 'rotate-45',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                  <div
                    className={cn(
                      'grid transition-all duration-300 ease-out',
                      isOpen
                        ? 'grid-rows-[1fr] opacity-100'
                        : 'grid-rows-[0fr] opacity-0',
                    )}
                    aria-hidden={!isOpen}
                  >
                    <div className="overflow-hidden">
                      <p className="pb-5 pr-8 text-sm leading-relaxed text-[#45556c] sm:text-base">
                        {item.a}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Closing Wash CTA Band */}
        <section
          className="relative overflow-hidden border-t border-[#e2e8f0] bg-[#f1f5f9] bg-cover bg-center py-24 text-center"
          style={{ backgroundImage: "url('/illustrations/sage-wash.jpg')" }}
        >
          <div className="relative z-10 mx-auto max-w-2xl px-4">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#45556c]">
              DIGITAL KHATA BUILT FOR NEIGHBOURHOOD STORES
            </p>
            <h2 className="mt-4 font-display text-4xl font-extrabold tracking-[-0.025em] text-[#0c2764] sm:text-5xl">
              Get started with TabSync
            </h2>
            <div className="mt-8">
              <Button type="button" size="lg" onClick={openRegisterModal}>
                Get started
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Inkwell Dark Footer */}
      <footer className="bg-[#0f172b] text-white">
        <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-8">
          <div className="border-t border-dotted border-white/25 pt-10" />

          <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
            <div className="space-y-4 md:col-span-6">
              <p className="font-display text-xl text-white">TabSync</p>
              <p className="max-w-md text-xs leading-relaxed text-white/75 sm:text-sm">
                Neighbourhood credit ledger, authoritative price catalogue, and bilingual
                shorthand order drafting designed for everyday store owners and trusted
                local shoppers.
              </p>
            </div>

            <div className="space-y-2.5 text-sm md:col-span-3">
              <p className="font-semibold text-white">Sections</p>
              <ul className="space-y-2 text-white/75">
                <li>
                  <a href="#orders" className="hover:text-white">
                    Shorthand Orders
                  </a>
                </li>
                <li>
                  <a href="#ledger" className="hover:text-white">
                    Daily Ledger
                  </a>
                </li>
                <li>
                  <a href="#portal" className="hover:text-white">
                    Customer Magic Links
                  </a>
                </li>
                <li>
                  <a href="#faq" className="hover:text-white">
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5 text-sm md:col-span-3">
              <p className="font-semibold text-white">Access</p>
              <ul className="space-y-2 text-white/75">
                <li>
                  <button
                    type="button"
                    onClick={openLoginModal}
                    className="cursor-pointer hover:text-white"
                  >
                    Owner Sign in
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={openRegisterModal}
                    className="cursor-pointer hover:text-white"
                  >
                    Create Shop Account
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-dotted border-white/25 pt-6 text-xs text-white/60">
            <span>Sunlit Open Ledger · Raise Design System</span>
            <span>© 2026 TabSync</span>
          </div>
        </div>
      </footer>

      <SignInModal
        open={isAuthModalOpen}
        mode={authModalMode}
        onModeChange={setAuthModalMode}
        onOpenChange={setIsAuthModalOpen}
      />
    </div>
  );
}
