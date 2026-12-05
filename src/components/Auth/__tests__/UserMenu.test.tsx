import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseOnlineStatus = vi.fn();
vi.mock('@/hooks/useOnlineStatus', () => ({
  useOnlineStatus: () => mockUseOnlineStatus(),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { user: { email: 'kev@example.com' } }, isLoading: false, signOut: vi.fn() }),
}));
// The real modal needs a QueryClient; what matters here is that the menu mounts it with the right props.
vi.mock('@/components/Agent', () => ({
  AgentModal: ({ onClose, tripId }: { onClose: () => void; tripId?: string }) => (
    <div aria-label="Trip agent" role="dialog">
      <p>Agent for {tripId ?? 'no trip'}</p>
      <button onClick={onClose} type="button">
        Close agent
      </button>
    </div>
  ),
}));

import { UserMenu } from '../UserMenu';

const renderMenu = (tripId?: string) =>
  render(
    <MemoryRouter>
      <UserMenu tripId={tripId} />
    </MemoryRouter>
  );

const avatar = () => screen.getByRole('button', { name: 'User menu' });
const askAgent = () => screen.getByRole('button', { name: /ask the agent/i });

describe('UserMenu agent entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseOnlineStatus.mockReturnValue(true);
  });

  it('puts "Ask the agent" first among the items of the opened menu', async () => {
    renderMenu('t1');
    expect(screen.queryByRole('button', { name: /ask the agent/i })).not.toBeInTheDocument();

    await userEvent.click(avatar());

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['K', 'Ask the agent', 'Trips', 'Sign out']);
    expect(askAgent()).toBeEnabled();
    expect(screen.queryByText('Needs a connection')).not.toBeInTheDocument();
  });

  it('disables it offline and says why in words', async () => {
    mockUseOnlineStatus.mockReturnValue(false);
    renderMenu('t1');

    await userEvent.click(avatar());

    expect(askAgent()).toBeDisabled();
    expect(askAgent()).toHaveTextContent('Needs a connection');
  });

  it('closes the menu and opens the agent dialog for the current trip', async () => {
    renderMenu('t1');
    await userEvent.click(avatar());

    await userEvent.click(askAgent());

    expect(screen.queryByRole('button', { name: /ask the agent/i })).not.toBeInTheDocument();
    expect(avatar()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('dialog', { name: 'Trip agent' })).toHaveTextContent('Agent for t1');
  });

  it('opens the agent dialog without a trip on the library page', async () => {
    renderMenu();
    await userEvent.click(avatar());

    await userEvent.click(askAgent());

    expect(screen.getByRole('dialog', { name: 'Trip agent' })).toHaveTextContent('Agent for no trip');
  });

  // The menu root is fixed at z-30; a modal inside it would be trapped under the
  // z-50 overlays that the rest of the page uses.
  it('renders the dialog beside the fixed root, not inside it', async () => {
    renderMenu('t1');
    await userEvent.click(avatar());
    await userEvent.click(askAgent());

    const root = avatar().parentElement as HTMLElement;
    expect(root).not.toContainElement(screen.getByRole('dialog', { name: 'Trip agent' }));
  });

  it('returns focus to the avatar when the dialog closes', async () => {
    renderMenu('t1');
    await userEvent.click(avatar());
    await userEvent.click(askAgent());

    await userEvent.click(screen.getByRole('button', { name: 'Close agent' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(avatar()).toHaveFocus();
  });
});

describe('UserMenu keyboard path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseOnlineStatus.mockReturnValue(true);
  });

  it('reaches "Ask the agent" with Tab from the avatar and opens the dialog with Enter', async () => {
    const user = userEvent.setup();
    renderMenu('t1');

    await user.tab();
    expect(avatar()).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.tab();

    expect(askAgent()).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('dialog', { name: 'Trip agent' })).toBeInTheDocument();
  });

  it('closes on Escape from a menu item and returns focus to the avatar', async () => {
    const user = userEvent.setup();
    renderMenu('t1');
    await user.tab();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(askAgent()).toHaveFocus();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('button', { name: /ask the agent/i })).not.toBeInTheDocument();
    expect(avatar()).toHaveAttribute('aria-expanded', 'false');
    expect(avatar()).toHaveFocus();
  });

  it('ignores Escape while the menu is closed', async () => {
    const user = userEvent.setup();
    renderMenu('t1');

    await user.keyboard('{Escape}');

    expect(avatar()).not.toHaveFocus();
  });
});

describe('UserMenu position', () => {
  it('sits 8px from the corner on a phone and 16px from sm up', () => {
    mockUseOnlineStatus.mockReturnValue(true);
    renderMenu();

    expect(avatar().parentElement).toHaveClass('fixed', 'top-2', 'right-2', 'z-30', 'sm:top-4', 'sm:right-4');
  });
});
