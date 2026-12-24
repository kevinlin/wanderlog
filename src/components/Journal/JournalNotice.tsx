import type { TripData } from '@/types';

interface JournalNoticeProps {
  isEmpty: boolean;
  trip: TripData;
}

export const JournalNotice = ({ isEmpty, trip }: JournalNoticeProps) => {
  // No journal_entries key at all means the journal never loaded (a cache from
  // 3.2.1), which is not the same as a journal with nothing in it.
  if (trip.journal_entries === undefined) {
    return (
      <p className="mb-3 rounded-lg bg-white/70 p-3 text-gray-700 text-sm">
        <span aria-hidden="true">☁️</span> Hermes's entries and photos will appear once the app is back online.
      </p>
    );
  }
  if (!isEmpty) {
    return null;
  }
  return (
    <p className="rounded-lg bg-white/70 p-4 text-center text-gray-700 text-sm">
      <span aria-hidden="true">📓</span> Nothing here yet. Tell Hermes how the day went.
    </p>
  );
};
