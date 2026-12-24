import type { ReactNode } from 'react';
import type { JournalEntry } from '@/types/trip';
import { formatMinutes } from '@/utils/tripUtils';

interface JournalEntryCardProps {
  actions?: ReactNode;
  // The entry's media strip.
  children?: ReactNode;
  entry: JournalEntry;
  onSelect?: (entryId: string) => void;
}

export const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const CARD = 'relative rounded-lg bg-white p-3 shadow-md transition-all duration-200';
// The title's own button covers the whole card, so the media strip and the
// actions (which sit above it) stay separate controls.
const SELECT_BUTTON =
  "text-left after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-alpine-teal";

export const JournalEntryCard = ({ entry, onSelect, actions, children }: JournalEntryCardProps) => {
  const meta = [entry.time, entry.duration_minutes ? formatMinutes(entry.duration_minutes) : undefined].filter(Boolean).join(' · ');

  return (
    <div className={`${CARD} ${onSelect ? 'hover:shadow-lg active:bg-orange-500/10' : ''}`}>
      <h4 className="font-semibold text-base text-gray-900">
        {onSelect ? (
          <button className={`${SELECT_BUTTON} touch-manipulation`} onClick={() => onSelect(entry.entry_id)} type="button">
            {entry.title}
          </button>
        ) : (
          entry.title
        )}
      </h4>
      {/* Under the title, where a visit card puts its time, so times line up down the rail. */}
      {meta && <p className="mt-0.5 text-gray-600 text-xs tabular-nums">{meta}</p>}
      {/* As written: the note is the journal, so it is never truncated or restyled as meta. */}
      {entry.note && <p className="mt-1 whitespace-pre-line text-gray-700 text-sm">{entry.note}</p>}
      {entry.place?.name && (
        <p className="mt-1 text-gray-600 text-xs">
          <span aria-hidden="true">📍</span> {entry.place.name}
        </p>
      )}
      {entry.source && <p className="mt-1 text-gray-600 text-xs">from {capitalise(entry.source)}</p>}
      {children && <div className="relative z-10 mt-2">{children}</div>}
      {actions && <div className="relative z-10 mt-2 flex justify-end">{actions}</div>}
    </div>
  );
};
