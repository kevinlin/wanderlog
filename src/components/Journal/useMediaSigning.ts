import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useSignedMediaUrls } from '@/hooks/useSignedMediaUrls';
import { mediaKeys } from '@/lib/queryClient';
import type { JournalDay } from '@/utils/journalUtils';
import type { MediaSigning } from './MediaStrip';

// One signed-URL query for every display copy these days show, so one refresh
// serves every thumbnail. Previews are signed by the viewer when it opens.
export const useMediaSigning = (days: JournalDay[]): MediaSigning => {
  const online = useOnlineStatus();
  const queryClient = useQueryClient();
  const paths = useMemo(
    () => [
      ...new Set(days.flatMap((day) => [...day.events.flatMap((event) => event.media), ...day.loose].map((item) => item.display_path))),
    ],
    [days]
  );
  const { urls, reportFailure, exhausted } = useSignedMediaUrls(paths);
  // While the first signing is in flight every URL is missing; that is waiting,
  // not failure, and must not spend the one refresh.
  const loading = paths.length > 0 && queryClient.getQueryState(mediaKeys.signed(paths))?.status === 'pending';
  return { exhausted, loading, online, reportFailure, urls };
};
