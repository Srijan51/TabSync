import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Bengali, PT_Serif, Wellfleet } from 'next/font/google';
import type { ReactNode } from 'react';
import { PwaRegistrar } from './_components/global/PwaRegistrar';
import { TestDataBadge } from './_components/global/TestDataBadge';
import { ToastProvider } from './_components/global/ToastProvider';
import './globals.css';

const wellfleet = Wellfleet({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-wellfleet',
  display: 'swap',
});

const ptSerif = PT_Serif({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-pt-serif',
  display: 'swap',
});

const notoSansBengali = Noto_Sans_Bengali({
  subsets: ['bengali'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-bengali',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TabSync — Digital Khata',
  description:
    'Mobile-first digital khata and hybrid ordering for neighbourhood retail.',
  appleWebApp: {
    capable: true,
    title: 'TabSync',
    statusBarStyle: 'default',
  },
};

export const viewport: Viewport = {
  themeColor: '#0c2764',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${wellfleet.variable} ${ptSerif.variable} ${notoSansBengali.variable}`}
    >
      <body className="min-h-dvh bg-white font-sans text-[#0f172b] antialiased">
        <PwaRegistrar />
        <TestDataBadge />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
