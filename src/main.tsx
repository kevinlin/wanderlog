import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AppStateProvider } from '@/contexts/AppStateContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { registerMutationDefaults, resumeQueuedWrites, shouldPersistMutation } from '@/lib/mutationDefaults';
import { PERSIST_MAX_AGE_MS, persister, queryClient, shouldPersistQuery } from '@/lib/queryClient';
import App from './App.tsx';

// Before render: a hydrated mutation recovers its callbacks only from the
// defaults registered against its key.
registerMutationDefaults(queryClient);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      // The provider restores the cache but does not resume paused mutations,
      // so a write queued offline needs this to fire after a restart.
      onSuccess={() => resumeQueuedWrites(queryClient)}
      persistOptions={{
        persister,
        maxAge: PERSIST_MAX_AGE_MS,
        buster: 'phase5-v1',
        dehydrateOptions: { shouldDehydrateMutation: shouldPersistMutation, shouldDehydrateQuery: shouldPersistQuery },
      }}
    >
      <AuthProvider>
        <AppStateProvider>
          <App />
        </AppStateProvider>
      </AuthProvider>
    </PersistQueryClientProvider>
  </StrictMode>
);
