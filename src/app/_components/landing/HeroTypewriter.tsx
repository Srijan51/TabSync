'use client';

import { useEffect, useState } from 'react';

const PHRASES = ['Running khata', 'Drafting orders', 'Collecting dues'] as const;

export function HeroTypewriter() {
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [charCount, setCharCount] = useState<number>(PHRASES[0].length);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (query.matches) {
      return;
    }

    const current = PHRASES[phraseIndex] ?? PHRASES[0];

    let delay = isDeleting ? 48 : 85;
    if (!isDeleting && charCount === current.length) {
      delay = 2200;
    } else if (isDeleting && charCount === 0) {
      delay = 280;
    }

    const timer = window.setTimeout(() => {
      if (!isDeleting) {
        if (charCount < current.length) {
          setCharCount((c) => c + 1);
        } else {
          setIsDeleting(true);
        }
      } else if (charCount > 0) {
        setCharCount((c) => c - 1);
      } else {
        setIsDeleting(false);
        setPhraseIndex((idx) => (idx + 1) % PHRASES.length);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [charCount, isDeleting, phraseIndex]);

  const currentPhrase = PHRASES[phraseIndex] ?? PHRASES[0];
  const visibleText = currentPhrase.slice(0, charCount);

  return (
    <span className="inline-flex min-h-[1.12em] items-center justify-center">
      <span>{visibleText}</span>
      <span
        aria-hidden="true"
        className="ml-1 inline-block h-[0.9em] w-[2.5px] animate-pulse bg-white/90"
      />
    </span>
  );
}
