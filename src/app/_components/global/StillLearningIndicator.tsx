'use client';

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Badge } from '../ui/badge';

export interface StillLearningIndicatorProps {
  memoryLearningUntil: string | null | undefined;
  forceActive?: boolean;
}

function calcSecondsLeft(untilIso: string | null | undefined): number {
  if (!untilIso) {
    return 0;
  }
  const targetMs = Date.parse(untilIso);
  if (Number.isNaN(targetMs)) {
    return 0;
  }
  return Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
}

export function StillLearningIndicator({
  memoryLearningUntil,
  forceActive = false,
}: StillLearningIndicatorProps) {
  const [nowTick, setNowTick] = useState<number>(0);

  useEffect(() => {
    if (!memoryLearningUntil) {
      return;
    }
    if (calcSecondsLeft(memoryLearningUntil) <= 0) {
      return;
    }
    const interval = setInterval(() => {
      setNowTick((t) => t + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [memoryLearningUntil]);

  // Read nowTick so compiler keeps interval re-evaluation active
  void nowTick;
  const secondsLeft = calcSecondsLeft(memoryLearningUntil);

  if (!forceActive && secondsLeft <= 0) {
    return null;
  }

  return (
    <Badge variant="learning" className="animate-pulse">
      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Still learning your latest update…
        {secondsLeft > 0 ? ` (${secondsLeft}s)` : ''}
      </span>
    </Badge>
  );
}
