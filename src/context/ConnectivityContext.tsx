'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import ConnectionToast from '@/components/ConnectionToast';

interface ConnectivityContextType {
    isOnline: boolean;
    checkConnection: () => Promise<boolean>;
}

const ConnectivityContext = createContext<ConnectivityContextType | undefined>(undefined);

/**
 * A tiny request to TMDB's image host, which every page depends on. The
 * packaged app serves its own files from inside the app (app://), so pinging
 * one of those (the old check) always "worked" and never noticed being
 * offline. no-cors: only whether the request got through matters.
 */
const PROBE_URL = 'https://image.tmdb.org/favicon.ico';
const PROBE_TIMEOUT_MS = 5000;
/** How often to re-check while online, and while offline (to notice recovery). */
const ONLINE_INTERVAL_MS = 30000;
const OFFLINE_INTERVAL_MS = 8000;
/** How long "You're back online" stays up. */
const BACK_ONLINE_MS = 3500;
/** Pause before re-checking a failed probe while online. */
const CONFIRM_OFFLINE_MS = 2000;

async function probe(): Promise<boolean> {
    if (!navigator.onLine) return false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
        await fetch(`${PROBE_URL}?t=${Date.now()}`, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: controller.signal });
        return true;
    } catch {
        return false;
    } finally {
        window.clearTimeout(timeout);
    }
}

export function ConnectivityProvider({ children }: { children: ReactNode }) {
    // Start online so nothing flashes on launch.
    const [isOnline, setIsOnline] = useState(true);
    const [checking, setChecking] = useState(false);
    const [showBack, setShowBack] = useState(false);
    const onlineRef = useRef(true);
    const backTimer = useRef(0);

    const apply = useCallback((online: boolean) => {
        const wasOnline = onlineRef.current;
        // Only a change of state touches the notice. (Clearing its timer on
        // every check left "You're back online" up for good whenever a
        // second check landed within those few seconds.)
        if (online === wasOnline) return;
        onlineRef.current = online;
        setIsOnline(online);
        window.clearTimeout(backTimer.current);
        if (online) {
            setShowBack(true);
            backTimer.current = window.setTimeout(() => setShowBack(false), BACK_ONLINE_MS);
        } else {
            setShowBack(false);
        }
    }, []);

    const checkConnection = useCallback(async () => {
        setChecking(true);
        let online = await probe();
        // One slow or dropped request is not "offline": while online, ask
        // again before saying so (unless the system itself reports offline).
        if (!online && onlineRef.current && navigator.onLine) {
            await new Promise(resolve => window.setTimeout(resolve, CONFIRM_OFFLINE_MS));
            online = await probe();
        }
        setChecking(false);
        apply(online);
        return online;
    }, [apply]);

    // The browser's own signals: going offline is trusted at once, coming back
    // is confirmed with a real request first.
    useEffect(() => {
        // First check right after mount (not during the effect itself).
        const first = window.setTimeout(checkConnection, 0);
        const handleOnline = () => { checkConnection(); };
        const handleOffline = () => apply(false);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.clearTimeout(first);
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
            window.clearTimeout(backTimer.current);
        };
    }, [checkConnection, apply]);

    // Periodic checks: relaxed while online, quicker while offline so the
    // "back online" notice follows soon after the connection returns.
    useEffect(() => {
        const id = window.setInterval(checkConnection, isOnline ? ONLINE_INTERVAL_MS : OFFLINE_INTERVAL_MS);
        return () => window.clearInterval(id);
    }, [checkConnection, isOnline]);

    return (
        <ConnectivityContext.Provider value={{ isOnline, checkConnection }}>
            {children}
            <ConnectionToast
                state={!isOnline ? 'offline' : showBack ? 'back' : null}
                checking={checking}
                onRetry={checkConnection}
            />
        </ConnectivityContext.Provider>
    );
}

export function useConnectivity() {
    const context = useContext(ConnectivityContext);
    if (context === undefined) {
        throw new Error('useConnectivity must be used within a ConnectivityProvider');
    }
    return context;
}
