'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ConnectionToastProps {
    /** null hides the pill. */
    state: 'offline' | 'back' | null;
    checking: boolean;
    onRetry: () => void;
}

/**
 * A small pill at the bottom of the window: it stays while the app is
 * offline (with a retry), and briefly says so when the connection is back.
 * It never covers the page, so whatever already loaded stays usable.
 */
export default function ConnectionToast({ state, checking, onRetry }: ConnectionToastProps) {
    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[950] flex justify-center px-4" aria-live="polite">
            <AnimatePresence mode="wait">
                {state && (
                    <motion.div
                        key={state}
                        role="status"
                        initial={{ opacity: 0, y: 24, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 16, scale: 0.97, transition: { duration: 0.25 } }}
                        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                        className={cn(
                            'pointer-events-auto flex items-center gap-3 rounded-full border py-2 pl-3 pr-2 text-sm font-semibold shadow-[0_18px_50px_rgba(0,0,0,0.55)]',
                            state === 'offline'
                                ? 'border-[rgba(239,154,136,0.35)] bg-[rgba(24,10,9,0.94)] text-[#f3c7bd]'
                                : 'border-[rgba(140,194,184,0.4)] bg-[rgba(4,26,23,0.94)] pr-4 text-[#bfe3dc]'
                        )}
                    >
                        <span
                            className={cn(
                                'flex h-7 w-7 items-center justify-center rounded-full',
                                state === 'offline' ? 'bg-[rgba(239,154,136,0.16)]' : 'bg-[rgba(140,194,184,0.18)]'
                            )}
                        >
                            {state === 'offline' ? <WifiOff size={15} /> : <Wifi size={15} />}
                        </span>
                        {state === 'offline' ? (
                            <>
                                <span>You&apos;re offline. Some pages and videos won&apos;t load.</span>
                                <button
                                    type="button"
                                    onClick={onRetry}
                                    disabled={checking}
                                    className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[13px] text-white transition-colors hover:bg-white/20 disabled:opacity-60"
                                >
                                    <RefreshCw size={13} className={checking ? 'animate-spin' : ''} />
                                    {checking ? 'Checking' : 'Retry'}
                                </button>
                            </>
                        ) : (
                            <span>You&apos;re back online.</span>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
