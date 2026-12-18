import type { Metadata } from 'next';
import { Inter, Noto_Sans_Bengali } from 'next/font/google';
import type { ReactNode } from 'react';
import { TestDataBadge } from './_components/global/TestDataBadge';
import { ToastProvider } from './_components/global/ToastProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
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
    'Mobile-first digital khata and hybrid ordering for neighbourhood kirana shops.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${notoSansBengali.variable}`}
    >
      <body className="min-h-dvh bg-[#FAF8F5] font-sans text-stone-900 antialiased">
        <TestDataBadge />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
