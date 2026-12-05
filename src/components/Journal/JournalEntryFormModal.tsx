import { PencilSquareIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DurationInput } from '@/components/Editing/DurationInput';
import { ItemModalShell } from '@/components/Editing/ItemModalShell';
import { ConfirmDialog } from '@/components/Layout/ConfirmDialog';
import { useDeleteJournalEntry, useUpdateJournalEntry } from '@/hooks/useJournalMutations';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import type { JournalEntryInput } from '@/services/supabaseService';
import type { JournalEntry, JournalMedia, TripData } from '@/types/trip';
import { formatVisitDay } from '@/utils/tripUtils';

const FIELD =
  'min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base focus:border-alpine-teal focus:outline-hidden focus:ring-2 focus:ring-alpine-teal/30 aria-invalid:border-red-600';
const LABEL = 'mb-1 block font-medium text-gray-700 text-sm';
const FIELD_ERROR = 'mt-1 text-red-600 text-xs';

// Off a control's own colour, never its only signal: each carries a word.
const ACTION =
  'inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-lg px-3 font-medium text-sm transition-colors focus-visible:outline-2 focus-visible:outline-alpine-teal focus-visible:outline-offset-2 disabled:opacity-50 motion-reduce:transition-none';

interface JournalEntryFormModalProps {
  entry: JournalEntry;
  isOpen: boolean;
  onClose: () => void;
  trip: TripData;
  tripId: string;
}

// Mounted per open, so the fields start from the entry each time.
export const JournalEntryFormModal = ({ entry, trip, tripId, isOpen, onClose }: JournalEntryFormModalProps) => {
  const online = useOnlineStatus();
  const mutation = useUpdateJournalEntry(tripId);
  const ids = useId();
  const titleRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(entry.title);
  const [date, setDate] = useState(entry.date);
  const [time, setTime] = useState(entry.time ?? '');
  const [duration, setDuration] = useState<number | undefined>(entry.duration_minutes);
  const [note, setNote] = useState(entry.note ?? '');
  const [placeName, setPlaceName] = useState(entry.place?.name ?? '');
  const [lat, setLat] = useState<number | undefined>(entry.place?.lat);
  const [lng, setLng] = useState<number | undefined>(entry.place?.lng);
  const [stopId, setStopId] = useState(entry.stop_id ?? '');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      titleRef.current?.focus();
    }
  }, [isOpen]);

  const hasPlace = placeName !== '' || lat !== undefined || lng !== undefined;

  const handleSubmit = () => {
    if (!online) {
      return;
    }
    const trimmedTitle = title.trim();
    setTitleError(trimmedTitle ? null : 'Give this entry a title.');
    setDateError(date ? null : 'Pick the day it happened.');
    if (!(trimmedTitle && date)) {
      return;
    }
    // Dense: a key the form leaves blank is sent undefined and clears the column.
    const input: JournalEntryInput = {
      title: trimmedTitle,
      date,
      time: time || undefined,
      durationMinutes: duration,
      note: note.trim() || undefined,
      placeName: placeName.trim() || undefined,
      lat,
      lng,
      stopId: stopId || undefined,
    };
    mutation.mutate({ entryId: entry.entry_id, input }, { onSuccess: onClose });
  };

  const error = online ? mutation.error?.message : "You're offline, so Save is off until you're back.";

  return createPortal(
    <ItemModalShell
      error={error}
      isOpen={isOpen}
      isPending={mutation.isPending}
      onClose={onClose}
      onSubmit={handleSubmit}
      submitDisabled={!online}
      title="Edit entry"
    >
      <div>
        <label className={LABEL} htmlFor={`${ids}-title`}>
          Title
        </label>
        <input
          aria-describedby={titleError ? `${ids}-title-error` : undefined}
          aria-invalid={titleError ? true : undefined}
          className={FIELD}
          id={`${ids}-title`}
          onChange={(e) => {
            setTitle(e.target.value);
            setTitleError(null);
          }}
          ref={titleRef}
          type="text"
          value={title}
        />
        {titleError && (
          <p className={FIELD_ERROR} id={`${ids}-title-error`} role="alert">
            {titleError}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL} htmlFor={`${ids}-date`}>
            Date
          </label>
          <input
            aria-describedby={dateError ? `${ids}-date-error` : undefined}
            aria-invalid={dateError ? true : undefined}
            className={FIELD}
            id={`${ids}-date`}
            onChange={(e) => {
              setDate(e.target.value);
              setDateError(null);
            }}
            type="date"
            value={date}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor={`${ids}-time`}>
            Time
          </label>
          <input className={FIELD} id={`${ids}-time`} onChange={(e) => setTime(e.target.value)} type="time" value={time} />
        </div>
        {dateError && (
          <p className={`${FIELD_ERROR} col-span-2 -mt-2`} id={`${ids}-date-error`} role="alert">
            {dateError}
          </p>
        )}
      </div>

      <div>
        <p className={LABEL}>Duration</p>
        <DurationInput minutes={duration} onChange={setDuration} />
      </div>

      <div>
        <label className={LABEL} htmlFor={`${ids}-note`}>
          Note
        </label>
        <textarea className={FIELD} id={`${ids}-note`} onChange={(e) => setNote(e.target.value)} rows={4} value={note} />
      </div>

      <div>
        <label className={LABEL} htmlFor={`${ids}-place`}>
          Place name
        </label>
        <div className="flex gap-2">
          <input
            className={`${FIELD} flex-1`}
            id={`${ids}-place`}
            onChange={(e) => setPlaceName(e.target.value)}
            type="text"
            value={placeName}
          />
          <button
            className={`${ACTION} shrink-0 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50`}
            disabled={!hasPlace}
            onClick={() => {
              setPlaceName('');
              setLat(undefined);
              setLng(undefined);
            }}
            type="button"
          >
            Clear place
          </button>
        </div>
        {lat !== undefined && lng !== undefined && (
          <p className="mt-1 text-gray-600 text-xs">
            <span aria-hidden="true">📍</span> Pinned on the map. Clear place removes the pin too.
          </p>
        )}
      </div>

      <div>
        <label className={LABEL} htmlFor={`${ids}-stop`}>
          Stop
        </label>
        <select className={FIELD} id={`${ids}-stop`} onChange={(e) => setStopId(e.target.value)} value={stopId}>
          <option value="">No stop</option>
          {trip.stops.map((s) => (
            <option key={s.stop_id} value={s.stop_id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
    </ItemModalShell>,
    document.body
  );
};

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

const mediaNoun = (items: JournalMedia[]): string => {
  const videos = items.filter((item) => item.kind === 'video').length;
  if (videos === 0) {
    return plural(items.length, 'photo');
  }
  return videos === items.length ? plural(items.length, 'video') : `${items.length} photos and videos`;
};

// Deleting an entry never deletes its photos: the database sets their entry
// link to null and they stay as day photos. The copy says where they land.
const deleteMessage = (entry: JournalEntry, trip: TripData): string => {
  const kept = (trip.journal_media ?? []).filter((item) => item.entry_id === entry.entry_id);
  if (kept.length === 0) {
    return 'Delete this entry?';
  }
  const dates = new Set(kept.map((item) => item.date));
  const [only] = dates;
  const where = dates.size === 1 && only ? `on ${formatVisitDay(only)}` : 'on their own days';
  return `Delete this entry? Its ${mediaNoun(kept)} ${kept.length === 1 ? 'stays' : 'stay'} ${where}.`;
};

interface JournalEntryActionsProps {
  entry: JournalEntry;
  trip: TripData;
  tripId: string;
}

// The entry card's tidy controls: the slot JournalTab leaves for them.
export const JournalEntryActions = ({ entry, trip, tripId }: JournalEntryActionsProps) => {
  const online = useOnlineStatus();
  const deleteMutation = useDeleteJournalEntry(tripId);
  const [open, setOpen] = useState<'edit' | 'delete' | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    const opener = open === 'delete' ? deleteRef : editRef;
    setOpen(null);
    opener.current?.focus();
  };

  return (
    <div className="flex gap-1">
      <button
        aria-label={`Edit ${entry.title}`}
        className={`${ACTION} text-gray-700 hover:bg-gray-100`}
        disabled={!online}
        onClick={() => setOpen('edit')}
        ref={editRef}
        type="button"
      >
        <PencilSquareIcon aria-hidden="true" className="h-4 w-4" />
        Edit
      </button>
      <button
        aria-label={`Delete ${entry.title}`}
        // Gray until hovered, like the visit cards' trash: a red Delete on every entry would be the loudest thing in the rail
        className={`${ACTION} text-gray-700 hover:bg-red-500/10 hover:text-red-700`}
        disabled={!online}
        onClick={() => setOpen('delete')}
        ref={deleteRef}
        type="button"
      >
        <TrashIcon aria-hidden="true" className="h-4 w-4" />
        Delete
      </button>
      {open === 'edit' && <JournalEntryFormModal entry={entry} isOpen onClose={close} trip={trip} tripId={tripId} />}
      {/* Offline the confirm steps aside, so its Delete can't be pressed; it comes back with the connection. */}
      {open === 'delete' &&
        online &&
        createPortal(
          <ConfirmDialog
            confirmLabel="Delete"
            message={deleteMessage(entry, trip)}
            onCancel={close}
            onConfirm={() => {
              deleteMutation.mutate({ entryId: entry.entry_id });
              setOpen(null);
            }}
            title="Delete entry"
          />,
          document.body
        )}
    </div>
  );
};
