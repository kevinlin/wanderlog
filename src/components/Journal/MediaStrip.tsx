import { PhotoIcon, PlayIcon } from '@heroicons/react/24/solid';
import { type ReactNode, useEffect, useState } from 'react';
import type { JournalMedia } from '@/types/trip';
import { formatClock, MediaViewer, mediaLabel } from './MediaViewer';

// What the strips share from the one signed-URL query of the tab.
export interface MediaSigning {
  exhausted: boolean;
  // The first signing is still in flight: a missing URL is not a failure yet.
  loading: boolean;
  online: boolean;
  reportFailure: () => void;
  urls: Record<string, string>;
}

interface MediaStripProps extends MediaSigning {
  // The full journal's rows: each item keeps its shape, with its caption under it.
  large?: boolean;
  media: JournalMedia[];
  renderActions?: (media: JournalMedia) => ReactNode;
  title: string;
}

interface ThumbProps extends MediaSigning {
  item: JournalMedia;
  label: string;
  onOpen: () => void;
  // Width over height. Without it the thumbnail is square.
  ratio?: number;
}

const Thumb = ({ item, label, onOpen, ratio, urls, exhausted, loading, online, reportFailure }: ThumbProps) => {
  const url = urls[item.display_path];
  // The URL that failed, not a flag: a refreshed URL gets its own try, and a
  // second failure settles on the placeholder.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(url) && url !== failedUrl;

  // A path the signing result left out can never fire onError, so it asks for
  // the same shared refresh a failed image does. Never while the first signing
  // is in flight, offline (the reconnect refetch covers it) or once the one
  // refresh is spent.
  useEffect(() => {
    if (!(url || loading || exhausted) && online) {
      reportFailure();
    }
  }, [url, loading, exhausted, online, reportFailure]);

  const handleError = () => {
    setFailedUrl(url ?? null);
    if (online && !exhausted) {
      reportFailure();
    }
  };

  return (
    <button
      aria-label={label}
      className="relative block aspect-square min-h-[44px] w-full touch-manipulation overflow-hidden rounded-lg bg-gray-100 shadow-md transition-all duration-200 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-alpine-teal focus-visible:outline-offset-2 active:scale-95 active:bg-orange-500/10 motion-reduce:transition-none motion-reduce:active:scale-100"
      data-media-thumb={item.media_id}
      onClick={onOpen}
      style={ratio ? { aspectRatio: ratio } : undefined}
      type="button"
    >
      {showImage ? (
        <img alt="" className="h-full w-full object-cover" decoding="async" loading="lazy" onError={handleError} src={url} />
      ) : (
        <span className="flex h-full w-full items-center justify-center bg-gray-100" data-testid="media-placeholder">
          <PhotoIcon aria-hidden="true" className="h-8 w-8 text-gray-400" />
        </span>
      )}
      {item.kind === 'video' && (
        <>
          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white">
              <PlayIcon className="h-5 w-5" />
            </span>
          </span>
          {item.duration_seconds !== undefined && (
            <span
              aria-hidden="true"
              className="absolute right-1 bottom-1 rounded-full bg-black/70 px-1.5 font-medium text-white text-xs tabular-nums"
            >
              {formatClock(item.duration_seconds)}
            </span>
          )}
        </>
      )}
    </button>
  );
};

const ROW_MIN_HEIGHT = 220;
const ROW_MAX_HEIGHT = 480;
// Hermes stores a size when the file has one.
const DEFAULT_RATIO = 4 / 3;

const ratioOf = ({ width, height }: JournalMedia): number => (width && height ? width / height : DEFAULT_RATIO);

// Growing and starting in proportion to its width, every item in a row ends at one height.
const rowItemStyle = (ratio: number) => ({ flex: `${ratio} 1 ${ratio * ROW_MIN_HEIGHT}px`, maxWidth: ratio * ROW_MAX_HEIGHT });

// Three across in the 384px panel. The viewer steps through this strip's items
// only: one event's media, or one day's loose photos.
export const MediaStrip = ({ large = false, media, title, renderActions, ...signing }: MediaStripProps) => {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  if (media.length === 0) {
    return null;
  }

  return (
    <>
      <div className={`relative z-10 ${large ? 'flex flex-wrap gap-2' : 'grid grid-cols-3 gap-1.5'}`}>
        {media.map((item, index) => {
          const ratio = large ? ratioOf(item) : undefined;
          const thumb = (
            <Thumb
              {...signing}
              item={item}
              key={item.media_id}
              label={mediaLabel(item, index, title)}
              onOpen={() => setOpenIndex(index)}
              ratio={ratio}
            />
          );
          if (!ratio) {
            return thumb;
          }
          return (
            <figure key={item.media_id} style={rowItemStyle(ratio)}>
              {thumb}
              {item.caption && <figcaption className="mt-1 text-pretty text-gray-600 text-sm">{item.caption}</figcaption>}
            </figure>
          );
        })}
      </div>
      {openIndex !== null && (
        <MediaViewer
          items={media}
          onClose={() => setOpenIndex(null)}
          onPhotoFail={() => {
            if (signing.online && !signing.exhausted) {
              signing.reportFailure();
            }
          }}
          renderActions={renderActions}
          startIndex={openIndex}
          title={title}
          urls={signing.urls}
        />
      )}
    </>
  );
};
