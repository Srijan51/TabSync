'use client';

import { useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { useToast } from '../global/ToastProvider';
import { Button, type ButtonProps } from '../ui/button';

export interface CopyMagicLinkButtonProps {
  url: string;
  label?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
}

export function CopyMagicLinkButton({
  url,
  label = 'Copy Shop Link',
  variant = 'outline',
  size = 'default',
  className,
}: CopyMagicLinkButtonProps) {
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();

  const isUnavailable = !url;

  const handleCopy = async () => {
    if (isUnavailable) {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      showToast({
        title: 'Magic Link copied',
        description: 'Ready to paste and send on WhatsApp.',
        variant: 'success',
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({
        title: 'Copy manually',
        description: url,
        variant: 'default',
      });
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={isUnavailable}
      title={
        isUnavailable
          ? 'Magic link unavailable (MAGIC_LINK_ENCRYPTION_KEY mismatch with stored token)'
          : undefined
      }
      onClick={handleCopy}
      className={className}
    >
      {copied ? (
        <>
          <Check className="h-4 w-4" aria-hidden="true" />
          <span>Copied!</span>
        </>
      ) : (
        <>
          <Link2 className="h-4 w-4" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </Button>
  );
}
