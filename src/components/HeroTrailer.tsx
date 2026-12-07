'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { Loader2, Play, Volume2, VolumeX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { loadYouTubeApi, YT_STATE, type YTPlayer } from '@/lib/youtube';
import styles from './HeroTrailer.module.css';

/**
 * What the hero should do around the trailer:
 *   idle     nothing yet (the backdrop and details show as usual)
 *   playing  the trailer is on screen and playing: the description folds
 *            away, the logo, rating row and buttons stay
 *   paused   the viewer clicked the trailer: it holds, the details come back
 *   done     closed, ended or unavailable: the backdrop is back
 */
export type TrailerPhase = 'idle' | 'playing' | 'paused' | 'done';

interface HeroTrailerProps {
    /** YouTube video id. Nothing happens when it is null. */
    videoKey: string | null;
    onPhaseChange?: (phase: TrailerPhase) => void;
    /**
     * True while the viewer is moving the pointer over a playing trailer: the
     * hero shows the description again, the way a video player shows its
     * controls, and hides it once the pointer rests or leaves.
     */
    onPeekChange?: (peeking: boolean) => void;
}

/** Wait before loading, so the page's own entrance plays first. */
const START_DELAY_MS = 1400;
/** A trailer that has not started by then is given up on quietly. */
const GIVE_UP_MS = 15000;
/** How long the trailer plays unseen before fading in (see onStateChange). */
const REVEAL_AFTER_MS = 4500;
/** Matches the CSS fade, so the player is removed only once it is invisible. */
const FADE_MS = 900;
/** Pointer resting over the picture this long hides the details again. */
const PEEK_IDLE_MS = 2600;
/** Grace period after the pointer leaves the hero. */
const PEEK_LEAVE_MS = 450;
/** Smaller pointer movements (or none, on a layout shift) do not count. */
const MOVE_THRESHOLD_PX = 3;

type Ending = 'closed' | 'ended' | 'failed';

/**
 * A YouTube trailer behind the details hero. It loads unseen behind the
 * backdrop and fades in, muted, once it is actually playing. No YouTube
 * controls: mute and close buttons sit top right, clicking the video pauses
 * or resumes it, and M / K do the same from the keyboard. Once closed or
 * finished it can be played again. It pauses on its own while the hero is
 * scrolled away or the window is hidden, and resumes when it is back.
 */
export default function HeroTrailer({ videoKey, onPhaseChange, onPeekChange }: HeroTrailerProps) {
    const stageRef = useRef<HTMLDivElement>(null);
    const screenRef = useRef<HTMLDivElement>(null);
    const clickLayerRef = useRef<HTMLButtonElement>(null);
    const playerRef = useRef<YTPlayer | null>(null);
    const phaseRef = useRef<TrailerPhase>('idle');
    const autoPaused = useRef(false);
    const inView = useRef(true);
    const mutedRef = useRef(true);
    const peekTimer = useRef(0);

    const [phase, setPhaseState] = useState<TrailerPhase>('idle');
    const [shown, setShown] = useState(false);
    const [muted, setMuted] = useState(true);
    const [peek, setPeek] = useState(false);
    /** Bumped to play the trailer again after it was closed or ended. */
    const [run, setRun] = useState(0);
    const [ending, setEnding] = useState<Ending | null>(null);

    const onPhaseRef = useRef(onPhaseChange);
    const onPeekRef = useRef(onPeekChange);
    useEffect(() => {
        onPhaseRef.current = onPhaseChange;
        onPeekRef.current = onPeekChange;
    }, [onPhaseChange, onPeekChange]);

    const setPhase = useCallback((next: TrailerPhase) => {
        if (phaseRef.current === next) return;
        phaseRef.current = next;
        setPhaseState(next);
        onPhaseRef.current?.(next);
    }, []);

    /** Show the details for a moment; they hide again after PEEK_IDLE_MS. */
    const peekFor = useCallback((ms: number | null) => {
        window.clearTimeout(peekTimer.current);
        setPeek(true);
        if (ms !== null) peekTimer.current = window.setTimeout(() => setPeek(false), ms);
    }, []);

    /** Fade the trailer out and hand the hero back to the backdrop. */
    const finish = useCallback((why: Ending) => {
        if (phaseRef.current === 'done') return;
        setShown(false);
        setEnding(why);
        setPhase('done');
        const player = playerRef.current;
        playerRef.current = null;
        window.setTimeout(() => {
            try { player?.destroy(); } catch { /* already gone */ }
        }, FADE_MS);
    }, [setPhase]);

    // Create the player: after the page has settled the first time, at once
    // when the viewer asks for it again.
    useEffect(() => {
        if (!videoKey) return;
        const screen = screenRef.current;
        if (!screen) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        let cancelled = false;
        let startedPlaying = false;
        let revealed = false;
        let giveUp = 0;
        const replay = run > 0;

        const start = window.setTimeout(async () => {
            try {
                const YT = await loadYouTubeApi();
                if (cancelled) return;

                // The API replaces this element with its iframe; React never
                // renders inside it, so the two do not fight over the DOM.
                const mount = document.createElement('div');
                screen.appendChild(mount);

                const origin = window.location.origin;
                const playerVars: Record<string, string | number> = {
                    autoplay: 1,
                    mute: 1,
                    controls: 0,
                    disablekb: 1,
                    fs: 0,
                    iv_load_policy: 3,
                    playsinline: 1,
                    rel: 0,
                    cc_load_policy: 0,
                };
                if (/^https?:/.test(origin)) playerVars.origin = origin;

                playerRef.current = new YT.Player(mount, {
                    videoId: videoKey,
                    host: 'https://www.youtube-nocookie.com',
                    playerVars,
                    events: {
                        onReady: event => {
                            if (cancelled) return;
                            // A replay keeps the sound setting the viewer chose
                            // (they clicked, so sound is allowed).
                            if (replay && !mutedRef.current) {
                                event.target.unMute();
                                event.target.setVolume(100);
                            } else {
                                event.target.mute();
                            }
                            if (!inView.current || document.hidden) {
                                autoPaused.current = true;
                                event.target.pauseVideo();
                                return;
                            }
                            // Muted autoplay normally starts by itself. Calling
                            // playVideo() on top of it makes YouTube show its
                            // play/pause icon over the picture, so only nudge
                            // a player that has not started.
                            const player = event.target;
                            window.setTimeout(() => {
                                if (!cancelled && !startedPlaying && !autoPaused.current) player.playVideo();
                            }, 1500);
                        },
                        onStateChange: event => {
                            if (cancelled) return;
                            if (event.data === YT_STATE.PLAYING) {
                                if (!startedPlaying) {
                                    startedPlaying = true;
                                    window.clearTimeout(giveUp);
                                    // YouTube shows its own pause icon over a
                                    // muted autoplay start for four to five
                                    // seconds (with controls=0 too), and
                                    // trailers open on studio logos and black
                                    // frames anyway: fade in once it is gone.
                                    // The hero reacts (description folds away)
                                    // at the same moment, not while the
                                    // trailer is still playing unseen.
                                    window.setTimeout(() => {
                                        if (cancelled || phaseRef.current === 'done') return;
                                        revealed = true;
                                        setShown(true);
                                        setEnding(null);
                                        if (!autoPaused.current) setPhase('playing');
                                    }, replay ? 1200 : REVEAL_AFTER_MS);
                                } else if (revealed && phaseRef.current !== 'done') {
                                    setPhase('playing');
                                }
                            } else if (event.data === YT_STATE.ENDED) {
                                finish('ended');
                            }
                        },
                        // Embedding disabled, removed video, player error: stay on the backdrop.
                        onError: () => { if (!cancelled) finish('failed'); },
                    },
                });

                giveUp = window.setTimeout(() => { if (!startedPlaying) finish('failed'); }, GIVE_UP_MS);
            } catch {
                if (!cancelled) finish('failed');
            }
        }, replay ? 0 : START_DELAY_MS);

        return () => {
            cancelled = true;
            window.clearTimeout(start);
            window.clearTimeout(giveUp);
            try { playerRef.current?.destroy(); } catch { /* already gone */ }
            playerRef.current = null;
            screen.replaceChildren();
        };
    }, [videoKey, run, finish, setPhase]);

    // Hold the trailer while the hero is scrolled away or the window is hidden.
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage || !videoKey) return;

        const sync = () => {
            const player = playerRef.current;
            if (!player || phaseRef.current === 'done') return;
            const visible = inView.current && !document.hidden;
            if (!visible && phaseRef.current !== 'paused' && !autoPaused.current) {
                autoPaused.current = true;
                player.pauseVideo();
            } else if (visible && autoPaused.current && phaseRef.current !== 'paused') {
                autoPaused.current = false;
                player.playVideo();
            }
        };

        const observer = new IntersectionObserver(([entry]) => {
            inView.current = entry.intersectionRatio >= 0.35;
            sync();
        }, { threshold: [0, 0.35, 1] });
        observer.observe(stage);
        document.addEventListener('visibilitychange', sync);
        return () => {
            observer.disconnect();
            document.removeEventListener('visibilitychange', sync);
        };
    }, [videoKey]);

    const active = shown && (phase === 'playing' || phase === 'paused');
    const peeking = phase === 'playing' && peek;
    const activeRef = useRef(false);
    useEffect(() => { activeRef.current = active; }, [active]);

    useEffect(() => { onPeekRef.current?.(peeking); }, [peeking]);

    // Pointer over the playing trailer brings the details back, like a video
    // player's controls. It depends only on the pointer moving inside the
    // hero, never on what is under it, so the details moving as they unfold
    // cannot switch it back off (the cause of the old flicker). While the
    // pointer is over the details or buttons themselves they stay open.
    useEffect(() => {
        if (!active) return;
        const hero = stageRef.current?.parentElement;
        if (!hero) return;
        let lastX = -1;
        let lastY = -1;

        const onMove = (e: PointerEvent) => {
            if (Math.abs(e.clientX - lastX) < MOVE_THRESHOLD_PX && Math.abs(e.clientY - lastY) < MOVE_THRESHOLD_PX) return;
            lastX = e.clientX;
            lastY = e.clientY;
            const overPicture = e.target === clickLayerRef.current || e.target === hero;
            peekFor(overPicture ? PEEK_IDLE_MS : null);
        };
        const onLeave = () => {
            lastX = lastY = -1;
            window.clearTimeout(peekTimer.current);
            peekTimer.current = window.setTimeout(() => setPeek(false), PEEK_LEAVE_MS);
        };

        hero.addEventListener('pointermove', onMove);
        hero.addEventListener('pointerleave', onLeave);
        return () => {
            hero.removeEventListener('pointermove', onMove);
            hero.removeEventListener('pointerleave', onLeave);
            window.clearTimeout(peekTimer.current);
        };
    }, [active, peekFor]);

    const togglePlay = useCallback(() => {
        const player = playerRef.current;
        if (!player) return;
        if (phaseRef.current === 'playing') {
            autoPaused.current = false;
            player.pauseVideo();
            setPhase('paused');
        } else if (phaseRef.current === 'paused') {
            player.playVideo();
            // Keep the details up for a moment, then let them fold away.
            peekFor(PEEK_IDLE_MS);
            setPhase('playing');
        }
    }, [setPhase, peekFor]);

    const toggleMute = useCallback(() => {
        const player = playerRef.current;
        if (!player) return;
        const next = !mutedRef.current;
        if (next) {
            player.mute();
        } else {
            player.unMute();
            player.setVolume(100);
        }
        mutedRef.current = next;
        setMuted(next);
    }, []);

    const playAgain = () => {
        setEnding(null);
        setPhase('idle');
        setRun(r => r + 1);
    };

    // Keyboard, on the details page: Space or K pauses and resumes the
    // trailer, M mutes it (the usual video-player keys). Space never scrolls
    // the page, trailer or not. Not while typing, nor with modifiers held.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
            const key = e.key.toLowerCase();
            const space = key === ' ' || e.code === 'Space';

            if (activeRef.current) {
                // Takes Space over from a focused button too (Chromium only
                // clicks a button on Space if its keydown went through).
                if (space || key === 'k') {
                    e.preventDefault();
                    if (!e.repeat) togglePlay();
                } else if (key === 'm' && !e.repeat) {
                    e.preventDefault();
                    toggleMute();
                }
                return;
            }
            // No trailer on screen: Space still must not scroll, but a focused
            // button or link keeps its own Space behaviour.
            if (space && !(el && el.closest('button, a, [role="button"], summary'))) e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [toggleMute, togglePlay]);

    if (!videoKey) return null;

    /** Clicking the trailer controls leaves focus where it was. */
    const keepFocus = (e: MouseEvent) => e.preventDefault();

    const canReplay = phase === 'done' && (ending === 'closed' || ending === 'ended');
    const replayLoading = run > 0 && phase === 'idle';

    return (
        <>
            <div ref={stageRef} className={cn(styles.stage, shown && styles.stageOn)} aria-hidden="true">
                <div ref={screenRef} className={styles.screen} />
            </div>

            {active && (
                <>
                    {/* The whole picture is the play/pause control. The
                        pointer hides while it rests on a playing trailer. */}
                    <button
                        ref={clickLayerRef}
                        type="button"
                        className={cn(styles.clickLayer, phase === 'playing' && !peek && styles.pointerIdle)}
                        onClick={togglePlay}
                        // Space and K do this from the keyboard; the layer
                        // never takes focus, so the keys always reach the
                        // trailer and no focus ring appears.
                        tabIndex={-1}
                        onMouseDown={keepFocus}
                        aria-label={phase === 'playing' ? 'Pause trailer (Space)' : 'Play trailer (Space)'}
                    />
                    <div className={styles.controls}>
                        <button
                            type="button"
                            className={styles.control}
                            onClick={toggleMute}
                            onMouseDown={keepFocus}
                            aria-label={muted ? 'Unmute trailer' : 'Mute trailer'}
                            title={muted ? 'Unmute (M)' : 'Mute (M)'}
                        >
                            {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
                        </button>
                        <button
                            type="button"
                            className={styles.control}
                            onClick={() => finish('closed')}
                            onMouseDown={keepFocus}
                            aria-label="Close trailer"
                            title="Close trailer"
                        >
                            <X size={19} />
                        </button>
                    </div>
                </>
            )}

            {(canReplay || replayLoading) && (
                <div className={styles.controls}>
                    <button
                        type="button"
                        className={styles.replay}
                        onClick={playAgain}
                        disabled={replayLoading}
                        aria-label="Play trailer again"
                    >
                        {replayLoading ? <Loader2 size={16} className={styles.spin} /> : <Play size={15} fill="currentColor" />}
                        <span>{replayLoading ? 'Loading trailer' : 'Watch trailer'}</span>
                    </button>
                </div>
            )}
        </>
    );
}
