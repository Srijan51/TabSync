import type { Metadata } from 'next';
import {
  DM_Mono,
  DM_Sans,
  Noto_Sans_Bengali,
  Roboto_Slab,
} from 'next/font/google';
import type { ReactNode } from 'react';
import { TestDataBadge } from './_components/global/TestDataBadge';
import { ToastProvider } from './_components/global/ToastProvider';
import './globals.css';

const robotoSlab = Roboto_Slab({
  subsets: ['latin'],
  weight: ['500', '700', '800'],
  variable: '--font-roboto-slab',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const dmMono = DM_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-dm-mono',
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
      className={`${robotoSlab.variable} ${dmSans.variable} ${dmMono.variable} ${notoSansBengali.variable}`}
    >
      <body className="min-h-dvh bg-[#fff6d2] font-sans text-black antialiased">
        <TestDataBadge />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
