'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, X } from 'lucide-react';
import { cn } from '../ui/utils';

export type ToastVariant = 'default' | 'success' | 'error';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  requestId?: string;
  variant?: ToastVariant;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      setTimeout(() => {
        dismiss(id);
      }, 5000);
    },
    [dismiss],
  );

  const handleCopyRef = async (toastId: string, requestId: string) => {
    try {
      await navigator.clipboard.writeText(requestId);
      setCopiedId(toastId);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-10 z-50 mx-auto flex max-w-lg flex-col gap-2 px-4 md:left-auto md:right-4 md:mx-0 md:w-full md:max-w-sm"
      >
        {toasts.map((toast) => {
          const isError = toast.variant === 'error';
          const isSuccess = toast.variant === 'success';
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-[20px] border-[1.5px] border-black p-4 shadow-[0_4px_12px_rgba(70,58,0,0.1)]',
                isError && 'bg-black text-white',
                isSuccess && 'bg-[#ffd801] text-black',
                !isError && !isSuccess && 'bg-white text-black',
              )}
            >
              {isError ? (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#ffd801]" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-black" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{toast.title}</p>
                {toast.description ? (
                  <p className="mt-0.5 text-sm opacity-90">{toast.description}</p>
                ) : null}
                {toast.requestId ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyRef(toast.id, toast.requestId!)}
                    className="mt-1 inline-flex items-center gap-1 font-mono text-xs opacity-85 hover:opacity-100"
                  >
                    <span>Ref: {toast.requestId}</span>
                    {copiedId === toast.id ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Close notification"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full hover:bg-black/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
