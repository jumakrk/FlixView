/* ---------------------------------------------------------------------------
   YouTube IFrame Player API: loaded once, on demand, for hero trailers.
   https://developers.google.com/youtube/iframe_api_reference
--------------------------------------------------------------------------- */

export interface YTPlayer {
    playVideo(): void;
    pauseVideo(): void;
    mute(): void;
    unMute(): void;
    isMuted(): boolean;
    setVolume(volume: number): void;
    getPlayerState(): number;
    destroy(): void;
}

export interface YTPlayerEvent {
    target: YTPlayer;
    data: number;
}

interface YTNamespace {
    Player: new (element: HTMLElement, options: {
        videoId: string;
        host?: string;
        playerVars?: Record<string, string | number>;
        events?: {
            onReady?: (event: YTPlayerEvent) => void;
            onStateChange?: (event: YTPlayerEvent) => void;
            onError?: (event: YTPlayerEvent) => void;
        };
    }) => YTPlayer;
}

declare global {
    interface Window {
        YT?: YTNamespace;
        onYouTubeIframeAPIReady?: () => void;
    }
}

/** YT.PlayerState values. */
export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;

let loading: Promise<YTNamespace> | null = null;

export function loadYouTubeApi(): Promise<YTNamespace> {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (loading) return loading;
    loading = new Promise<YTNamespace>((resolve, reject) => {
        const previous = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
            previous?.();
            if (window.YT) resolve(window.YT);
        };
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
            loading = null;
            script.remove();
            reject(new Error('YouTube player API could not be loaded'));
        };
        document.head.appendChild(script);
    });
    return loading;
}

interface TmdbVideo {
    key: string;
    site: string;
    type: string;
    official?: boolean;
}

/**
 * The best YouTube trailer from a TMDB video list: an official trailer first,
 * then any trailer, then a teaser. Null when there is none.
 */
export function pickTmdbTrailer(videos: TmdbVideo[] | undefined | null): string | null {
    const youtube = (videos ?? []).filter(video => video.site === 'YouTube' && video.key);
    const rank = (video: TmdbVideo) =>
        video.type === 'Trailer' ? (video.official ? 0 : 1) : video.type === 'Teaser' ? 2 : 3;
    const best = youtube.filter(video => rank(video) < 3).sort((a, b) => rank(a) - rank(b))[0];
    return best ? best.key : null;
}

/** A YouTube video id is 11 characters of letters, digits, - and _. */
const YOUTUBE_ID = /^[\w-]{11}$/;

/**
 * AniList's trailer field, when it points at YouTube. Ids are trimmed: some
 * AniList entries carry stray whitespace (e.g. a trailing tab), which YouTube
 * rejects.
 */
export function pickAniListTrailer(trailer: { id?: string | null; site?: string | null } | null | undefined): string | null {
    const id = trailer?.id?.trim();
    return id && YOUTUBE_ID.test(id) && trailer?.site?.toLowerCase() === 'youtube' ? id : null;
}
