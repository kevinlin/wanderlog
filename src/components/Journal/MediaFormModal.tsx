import { PencilSquareIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ItemModalShell } from '@/components/Editing/ItemModalShell';
import { ConfirmDialog } from '@/components/Layout/ConfirmDialog';
import { useDeleteMedia, useMoveMedia, useUpdateMediaCaption } from '@/hooks/useJournalMutations';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import type { JournalMedia, TripData } from '@/types/trip';
import { buildMoveOptions } from './moveOptions';

const FIELD =
  'min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base focus:border-alpine-teal focus:outline-hidden focus:ring-2 focus:ring-alpine-teal/30';
const LABEL = 'mb-1 block font-medium text-gray-700 text-sm';

// These sit on the viewer's dark scrim, so the colours are the light ones.
const ACTION =
  'inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg px-3 font-medium text-sm transition-colors focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2 disabled:opacity-50 motion-reduce:transition-none';

// Escape belongs to the topmost layer. The viewer closes on an Escape that
// starts inside it, so these layers are portalled out of its DOM and listen on
// the document, which also covers focus that has fallen back to the body.
const useEscape = (onEscape: () => void) => {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        latest.current();
      }
    };
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, []);
};

const kindName = (media: JournalMedia): string => (media.kind === 'video' ? 'video' : 'photo');

interface MediaFormModalProps {
  isOpen: boolean;
  media: JournalMedia;
  onClose: () => void;
  trip: TripData;
  tripId: string;
}

const FormBody = ({ media, trip, tripId, onClose }: Omit<MediaFormModalProps, 'isOpen'>) => {
  const online = useOnlineStatus();
  const captionMutation = useUpdateMediaCaption(tripId);
  const moveMutation = useMoveMedia(tripId);
  const ids = useId();
  const captionRef = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState(media.caption ?? '');
  const [moveValue, setMoveValue] = useState('');

  useEscape(onClose);
  useEffect(() => {
    captionRef.current?.focus();
  }, []);

  // A group whose only option was the current parent has nothing to show.
  const groups = useMemo(() => buildMoveOptions(trip, media).filter((group) => group.options.length > 0), [trip, media]);

  const handleSubmit = async () => {
    if (!online) {
      return;
    }
    const nextCaption = caption.trim() || undefined;
    const target = groups.flatMap((group) => group.options).find((option) => option.value === moveValue);
    // One after the other, so a caption that fails never leaves the photo moved.
    // A failure rolls itself back and shows its own toast; the form stays open
    // with the message.
    try {
      if (nextCaption !== media.caption) {
        await captionMutation.mutateAsync({ mediaId: media.media_id, caption: nextCaption });
      }
      if (target) {
        await moveMutation.mutateAsync({ mediaId: media.media_id, move: target.move });
      }
      onClose();
    } catch {
      // Reported through the mutations' error state.
    }
  };

  const error = online
    ? (captionMutation.error?.message ?? moveMutation.error?.message)
    : "You're offline, so Save is off until you're back.";

  return (
    <ItemModalShell
      error={error}
      isOpen
      isPending={captionMutation.isPending || moveMutation.isPending}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitDisabled={!online}
      title={`Edit ${kindName(media)}`}
    >
      <div>
        <label className={LABEL} htmlFor={`${ids}-caption`}>
          Caption
        </label>
        <input
          className={FIELD}
          id={`${ids}-caption`}
          onChange={(e) => setCaption(e.target.value)}
          ref={captionRef}
          type="text"
          value={caption}
        />
      </div>
      <div>
        <label className={LABEL} htmlFor={`${ids}-move`}>
          Move to
        </label>
        <select className={FIELD} id={`${ids}-move`} onChange={(e) => setMoveValue(e.target.value)} value={moveValue}>
          <option value="">Keep it where it is</option>
          {groups.map((group) => (
            <optgroup key={group.date ?? 'undated'} label={group.label}>
              {group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </ItemModalShell>
  );
};

// Mounted per open, so the fields start from the item each time.
export const MediaFormModal = ({ isOpen, ...rest }: MediaFormModalProps) =>
  isOpen ? createPortal(<FormBody {...rest} />, document.body) : null;

const DeleteConfirm = ({ media, onCancel, onConfirm }: { media: JournalMedia; onCancel: () => void; onConfirm: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onCancel);
  // Cancel is the first button: a destructive question opens on the safe answer.
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
  }, []);
  const kind = kindName(media);
  return (
    <div ref={ref}>
      <ConfirmDialog
        confirmLabel="Delete"
        message={`Delete this ${kind}? This can't be undone.`}
        onCancel={onCancel}
        onConfirm={onConfirm}
        title={`Delete ${kind}`}
      />
    </div>
  );
};

interface JournalMediaActionsProps {
  media: JournalMedia;
  trip: TripData;
  tripId: string;
}

// The viewer's tidy controls. Keyed by the caller on media_id, so stepping to
// another item starts with both closed.
export const JournalMediaActions = ({ media, trip, tripId }: JournalMediaActionsProps) => {
  const online = useOnlineStatus();
  const deleteMutation = useDeleteMedia(tripId);
  const [open, setOpen] = useState<'edit' | 'delete' | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const kind = kindName(media);

  // Back onto the control that opened the layer, which is inside the viewer.
  const close = () => {
    const opener = open === 'delete' ? deleteRef : editRef;
    setOpen(null);
    opener.current?.focus();
  };

  return (
    <div className="flex gap-1">
      <button
        aria-label={`Edit ${kind}`}
        className={`${ACTION} text-white hover:bg-white/10`}
        disabled={!online}
        onClick={() => setOpen('edit')}
        ref={editRef}
        type="button"
      >
        <PencilSquareIcon aria-hidden="true" className="h-4 w-4" />
        Edit
      </button>
      <button
        aria-label={`Delete ${kind}`}
        className={`${ACTION} text-red-300 hover:bg-red-500/20`}
        disabled={!online}
        onClick={() => setOpen('delete')}
        ref={deleteRef}
        type="button"
      >
        <TrashIcon aria-hidden="true" className="h-4 w-4" />
        Delete
      </button>
      <MediaFormModal isOpen={open === 'edit'} media={media} onClose={close} trip={trip} tripId={tripId} />
      {/* Offline the confirm steps aside, so its Delete can't be pressed; it comes back with the connection. */}
      {open === 'delete' &&
        online &&
        createPortal(
          <DeleteConfirm
            media={media}
            onCancel={close}
            onConfirm={() => {
              deleteMutation.mutate({ media });
              setOpen(null);
            }}
          />,
          document.body
        )}
    </div>
  );
};
