import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunAgentParams } from '@/services/agentService';

const runAgentMock = vi.fn();
vi.mock('@/services/agentService', () => ({
  runAgent: (params: RunAgentParams) => runAgentMock(params),
}));
const navigateMock = vi.fn();
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => navigateMock,
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    session: { access_token: 'jwt', user: { email: 'kev@example.com' } },
    isLoading: false,
    signOut: vi.fn(),
  }),
}));

import { AgentModal } from '../AgentModal';

const renderModal = (props: { isOpen: boolean; onClose: () => void; tripId?: string }) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AgentModal {...props} />
      </MemoryRouter>
    </QueryClientProvider>
  );

const submitPrompt = async (prompt: string): Promise<void> => {
  await userEvent.type(screen.getByRole('textbox'), prompt);
  await userEvent.click(screen.getByRole('button', { name: /ask agent/i }));
};

describe('AgentModal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('submits a prompt and shows streamed progress lines', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'progress', message: 'Listing trips…' });
      onEvent({ type: 'result', summary: 'You have 2 trips.', answer: 'You have 2 trips.', tripId: null });
    });
    renderModal({ isOpen: true, onClose: vi.fn() });
    await submitPrompt('how many trips?');
    expect(await screen.findByText('Listing trips…')).toBeInTheDocument();
    expect(await screen.findByText('You have 2 trips.')).toBeInTheDocument();
  });

  it('shows error events in the result view', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'error', message: 'The AI service could not complete the request', detail: 'timeout' });
    });
    renderModal({ isOpen: true, onClose: vi.fn() });
    await submitPrompt('q');
    expect(await screen.findByText(/could not complete/i)).toBeInTheDocument();
  });

  it('shows a thrown request failure', async () => {
    runAgentMock.mockRejectedValue(new Error('Invalid or expired token'));
    renderModal({ isOpen: true, onClose: vi.fn() });
    await submitPrompt('q');
    expect(await screen.findByText('Invalid or expired token')).toBeInTheDocument();
  });

  it('resets to input state when reopened', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'result', summary: 'Done.', answer: 'Done.', tripId: null });
    });
    const onClose = vi.fn();
    const { rerender } = renderModal({ isOpen: true, onClose });
    await submitPrompt('q');
    expect(await screen.findByText('Done.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalled();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AgentModal isOpen={false} onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AgentModal isOpen onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.queryByText('Done.')).not.toBeInTheDocument();
  });

  it('puts focus in the prompt when it opens', () => {
    renderModal({ isOpen: true, onClose: vi.fn() });
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    renderModal({ isOpen: true, onClose });

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops listening for Escape once it is closed', async () => {
    const onClose = vi.fn();
    const modal = (isOpen: boolean) => (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AgentModal isOpen={isOpen} onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(modal(true));
    rerender(modal(false));

    await userEvent.keyboard('{Escape}');

    expect(onClose).not.toHaveBeenCalled();
  });

  it('disables submit on an empty prompt', () => {
    renderModal({ isOpen: true, onClose: vi.fn() });
    expect(screen.getByRole('button', { name: /ask agent/i })).toBeDisabled();
  });

  it('renders a structured change list grouped by entity', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'change', op: 'created', entity: 'activity', id: 'a1', name: 'Ramen dinner' });
      onEvent({ type: 'change', op: 'deleted', entity: 'waypoint', id: 'w1', name: 'Lookout' });
      onEvent({ type: 'result', summary: 'Done.', answer: null, tripId: null });
    });
    renderModal({ isOpen: true, onClose: vi.fn(), tripId: 't1' });
    await submitPrompt('add ramen, remove lookout');
    expect(await screen.findByText('Activities')).toBeInTheDocument();
    expect(screen.getByText('Added: Ramen dinner')).toBeInTheDocument();
    expect(screen.getByText('Scenic waypoints')).toBeInTheDocument();
    expect(screen.getByText('Deleted: Lookout')).toBeInTheDocument();
  });

  it('shows no change section for a pure Q&A run', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'result', summary: 'Two trips.', answer: 'Two trips.', tripId: null });
    });
    renderModal({ isOpen: true, onClose: vi.fn() });
    await submitPrompt('how many trips?');
    expect(await screen.findByText('Two trips.')).toBeInTheDocument();
    expect(screen.queryByText('Changes')).not.toBeInTheDocument();
  });

  it('shows Open trip and navigates when the result carries a tripId', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'change', op: 'created', entity: 'trip', id: 't-new', name: 'Tokyo with kids' });
      onEvent({ type: 'result', summary: 'Created the Tokyo trip.', answer: null, tripId: 't-new' });
    });
    renderModal({ isOpen: true, onClose: vi.fn() });
    await submitPrompt('plan a tokyo trip');
    await userEvent.click(await screen.findByRole('button', { name: /open trip/i }));
    expect(navigateMock).toHaveBeenCalledWith('/trips/t-new');
  });

  it('shows no Open trip button when tripId is null', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'result', summary: 'Two trips.', answer: 'Two trips.', tripId: null });
    });
    renderModal({ isOpen: true, onClose: vi.fn() });
    await submitPrompt('how many trips?');
    expect(await screen.findByText('Two trips.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /open trip/i })).not.toBeInTheDocument();
  });

  it('clears collected changes on Ask another', async () => {
    runAgentMock.mockImplementation(async ({ onEvent }: RunAgentParams) => {
      onEvent({ type: 'change', op: 'created', entity: 'activity', id: 'a1', name: 'Ramen dinner' });
      onEvent({ type: 'result', summary: 'Done.', answer: null, tripId: null });
    });
    renderModal({ isOpen: true, onClose: vi.fn(), tripId: 't1' });
    await submitPrompt('add ramen');
    expect(await screen.findByText('Added: Ramen dinner')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /ask another/i }));
    expect(screen.queryByText('Added: Ramen dinner')).not.toBeInTheDocument();
    expect(screen.queryByText('Changes')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('');
  });
});
