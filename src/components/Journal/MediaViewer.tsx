import { ChevronLeftIcon, ChevronRightIcon, PhotoIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { signMediaPaths } from '@/services/supabaseService';
import type { JournalMedia } from '@/types/trip';

const SECONDS_PER_MINUTE = 60;
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])';

export const formatClock = (totalSeconds: number): string => {
  const whole = Math.round(totalSeconds);
  return `${Math.floor(whole / SECONDS_PER_MINUTE)}:${String(whole % SECONDS_PER_MINUTE).padStart(2, '0')}`;
};

// What a screen reader hears for one item: the caption when there is one,
// otherwise its place in the event, and a video's length either way.
export const mediaLabel = (item: JournalMedia, index: number, title: string): string => {
  if (item.kind === 'photo') {
    return item.caption ?? `Photo ${index + 1} of ${title}`;
  }
  const parts = [item.caption ? `${item.caption}, video` : `Video ${index + 1} of ${title}`];
  if (item.duration_seconds !== undefined) {
    parts.push(formatClock(item.duration_seconds));
  }
  return parts.join(', ');
};

interface MediaViewerProps {
  items: JournalMedia[];
  onClose: () => void;
  // A photo failed to load: its URL may have expired while the page was open.
  onPhotoFail?: () => void;
  renderActions?: (media: JournalMedia) => ReactNode;
  startIndex: number;
  title: string;
  urls: Record<string, string>;
}

const Placeholder = ({ children }: { children: ReactNode }) => (
  <div
    className="flex h-full w-full flex-col items-center justify-center gap-2 text-center text-sm text-white/80"
    data-testid="media-placeholder"
  >
    <PhotoIcon aria-hidden="true" className="h-10 w-10 text-white/60" />
    <p>{children}</p>
  </div>
);

const Photo = ({ alt, onFail, url }: { alt: string; onFail?: () => void; url: string | undefined }) => {
  // The URL that failed, not a flag: a refreshed URL gets its own try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || url === failedUrl) {
    return <Placeholder>This photo isn't available right now.</Placeholder>;
  }
  return (
    <img
      alt={alt}
      className="max-h-full max-w-full rounded-lg object-contain"
      decoding="async"
      onError={() => {
        setFailedUrl(url);
        onFail?.();
      }}
      src={url}
    />
  );
};

type PlayerState = { phase: 'signing' } | { phase: 'ready'; src: string } | { phase: 'failed' };

const sign = (path: string): Promise<PlayerState> =>
  signMediaPaths([path]).then(
    (signed): PlayerState => (signed[path] ? { phase: 'ready', src: signed[path] } : { phase: 'failed' }),
    (): PlayerState => ({ phase: 'failed' })
  );

// Signs the preview when it mounts, never the original. One re-sign if it fails
// mid-viewing (the URL outlives its hour when the viewer stays open), at the
// same position. Keyed per item by the caller, so stepping away unmounts it.
const VideoPlayer = ({ media, poster }: { media: JournalMedia; poster: string | undefined }) => {
  const previewPath = media.preview_path;
  const [state, setState] = useState<PlayerState>({ phase: 'signing' });
  const videoRef = useRef<HTMLVideoElement>(null);
  const resigned = useRef(false);
  const resumeAt = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!previewPath) {
      setState({ phase: 'failed' });
      return;
    }
    sign(previewPath).then((next) => {
      if (!cancelled) {
        setState(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [previewPath]);

  const src = state.phase === 'ready' ? state.src : null;
  useEffect(() => {
    const el = videoRef.current;
    // An unmounted or replaced video must not keep playing: stepping on or
    // closing the viewer never leaves audio behind.
    return () => el?.pause();
  }, [src]);

  const handleError = () => {
    if (resigned.current || !previewPath) {
      setState({ phase: 'failed' });
      return;
    }
    resigned.current = true;
    resumeAt.current = videoRef.current?.currentTime ?? 0;
    sign(previewPath).then(setState);
  };

  const handleLoadedMetadata = () => {
    if (resumeAt.current !== null && videoRef.current) {
      videoRef.current.currentTime = resumeAt.current;
      resumeAt.current = null;
    }
  };

  if (state.phase === 'failed') {
    return <Placeholder>This video can't be played right now.</Placeholder>;
  }
  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center gap-3 text-sm text-white/80">
        <div className="h-6 w-6 animate-spin rounded-full border-white border-b-2 motion-reduce:animate-none" />
        <p>Getting the video ready…</p>
      </div>
    );
  }
  return (
    // biome-ignore lint/a11y/useMediaCaption: Hermes's previews carry no caption track; the caption sits below the player
    <video
      className="max-h-full max-w-full rounded-lg"
      controls
      onError={handleError}
      onLoadedMetadata={handleLoadedMetadata}
      playsInline
      poster={poster}
      preload="metadata"
      ref={videoRef}
      src={src}
    />
  );
};

const stepButton =
  'flex min-h-[44px] min-w-[44px] touch-manipulation items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white active:bg-white/30 aria-disabled:opacity-40';

export const MediaViewer = ({ items, startIndex, title, urls, onClose, onPhotoFail, renderActions }: MediaViewerProps) => {
  const [shownIndex, setIndex] = useState(() => Math.min(Math.max(startIndex, 0), Math.max(items.length - 1, 0)));
  // Deleting or moving the last item on screen leaves the index past the end;
  // the viewer shows the one before it instead of going blank.
  const index = Math.min(shownIndex, Math.max(items.length - 1, 0));
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const current = items[index];
  const currentId = useRef(current?.media_id);

  useEffect(() => {
    currentId.current = current?.media_id;
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      // Back to the thumbnail of the item last seen, or to whatever opened the viewer.
      const thumb = currentId.current ? document.querySelector<HTMLElement>(`[data-media-thumb="${currentId.current}"]`) : null;
      (thumb ?? opener)?.focus();
    };
  }, []);

  if (!current) {
    return null;
  }

  const go = (delta: number) => setIndex(Math.min(Math.max(index + delta, 0), items.length - 1));

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const dialog = dialogRef.current;
    // A modal opened from the actions slot bubbles through React's tree but sits
    // outside this dialog's DOM; its keys are its own.
    if (!(dialog && event.target instanceof Node && dialog.contains(event.target))) {
      return;
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Tab') {
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0];
      const last = focusable.at(-1);
      const active = document.activeElement;
      if (!(first && last)) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    // A focused video keeps the arrow keys for scrubbing.
    if (event.target instanceof HTMLVideoElement) {
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    }
  };

  const backdropClick = (event: React.MouseEvent) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const dialog = (
    <div
      aria-labelledby={titleId}
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4 text-white outline-hidden"
      onClick={backdropClick}
      onKeyDown={handleKeyDown}
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h2 className="truncate font-semibold text-base" id={titleId}>
            {title}
          </h2>
          <p aria-live="polite" className="text-sm text-white/80">
            {index + 1} of {items.length}
          </p>
        </div>
        <button aria-label="Close" className={stepButton} onClick={onClose} type="button">
          <XMarkIcon className="h-6 w-6" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center gap-2">
        <button aria-disabled={index === 0} aria-label="Previous" className={stepButton} onClick={() => go(-1)} type="button">
          <ChevronLeftIcon className="h-6 w-6" />
        </button>
        <div className="flex h-full min-w-0 flex-1 items-center justify-center">
          {current.kind === 'photo' ? (
            <Photo alt={mediaLabel(current, index, title)} key={current.media_id} onFail={onPhotoFail} url={urls[current.display_path]} />
          ) : (
            <VideoPlayer key={current.media_id} media={current} poster={urls[current.display_path]} />
          )}
        </div>
        <button aria-disabled={index === items.length - 1} aria-label="Next" className={stepButton} onClick={() => go(1)} type="button">
          <ChevronRightIcon className="h-6 w-6" />
        </button>
      </div>

      <div className="shrink-0 pt-3 text-center">
        {current.caption && <p className="mx-auto max-w-prose text-base">{current.caption}</p>}
        {renderActions && <div className="mt-2 flex justify-center">{renderActions(current)}</div>}
      </div>
    </div>
  );

  return createPortal(dialog, document.body);
};
