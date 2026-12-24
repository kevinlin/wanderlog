import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalMedia } from '@/types/trip';
import { MediaStrip } from '../MediaStrip';
import { MediaViewer } from '../MediaViewer';
import { media, video } from './fixtures';

const signMediaPaths = vi.hoisted(() => vi.fn());
vi.mock('@/services/supabaseService', () => ({ signMediaPaths }));

const PREVIEW = 't1/v1/preview.mp4';
const items: JournalMedia[] = [
  media('p1', '2026-12-12', { caption: 'Lanterns' }),
  video('v1', '2026-12-12', { caption: 'The finale' }),
  media('p2', '2026-12-12'),
];
const urls = Object.fromEntries(items.map((m) => [m.display_path, `https://signed.test/${m.display_path}`]));

const renderViewer = (props: Partial<React.ComponentProps<typeof MediaViewer>> = {}) => {
  const onClose = vi.fn();
  const view = render(<MediaViewer items={items} onClose={onClose} startIndex={0} title="Drone show" urls={urls} {...props} />);
  return { onClose, ...view };
};

const renderStrip = () =>
  render(<MediaStrip exhausted={false} loading={false} media={items} online reportFailure={vi.fn()} title="Drone show" urls={urls} />);

let pause: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  signMediaPaths.mockReset();
  signMediaPaths.mockResolvedValue({ [PREVIEW]: 'https://signed.test/preview-1' });
  // jsdom does not implement media playback.
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  // Unmount while pause is still stubbed: jsdom's own would complain.
  cleanup();
  vi.restoreAllMocks();
});

describe('MediaViewer', () => {
  it('is a modal dialog that names itself and shows the first photo with its caption', () => {
    renderViewer();

    const dialog = screen.getByRole('dialog', { name: 'Drone show' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('img', { name: 'Lanterns' })).toHaveAttribute('src', 'https://signed.test/t1/p1/display.jpg');
    expect(within(dialog).getByText('Lanterns')).toBeInTheDocument();
    expect(within(dialog).getByText('1 of 3')).toBeInTheDocument();
  });

  it('steps with the buttons and the arrow keys', async () => {
    const user = userEvent.setup();
    renderViewer();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());

    await user.keyboard('{ArrowRight}');
    expect(screen.getByText('3 of 3')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Photo 3 of Drone show' })).toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('2 of 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
  });

  it('does not step past either end', async () => {
    const user = userEvent.setup();
    const { onClose } = renderViewer({ startIndex: 0 });

    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveAttribute('aria-disabled', 'true');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const { onClose } = renderViewer();

    await userEvent.setup().keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from the close button, with a 44px target', async () => {
    const { onClose } = renderViewer();

    const close = screen.getByRole('button', { name: 'Close' });
    expect(close.className).toMatch(/min-h-\[44px\]/);
    await userEvent.setup().click(close);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a placeholder, not a broken image, for a photo with no signed URL', () => {
    renderViewer({ urls: {} });

    expect(screen.getByTestId('media-placeholder')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Lanterns' })).not.toBeInTheDocument();
  });

  it('reports a photo that fails, and shows it again when a fresh URL arrives', () => {
    const onPhotoFail = vi.fn();
    const { rerender } = renderViewer({ onPhotoFail });
    fireEvent.error(screen.getByRole('img', { name: 'Lanterns' }));
    expect(onPhotoFail).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('media-placeholder')).toBeInTheDocument();

    const fresh = { ...urls, 't1/p1/display.jpg': 'https://signed.test/fresh' };
    rerender(<MediaViewer items={items} onClose={vi.fn()} startIndex={0} title="Drone show" urls={fresh} />);
    expect(screen.getByRole('img', { name: 'Lanterns' })).toHaveAttribute('src', 'https://signed.test/fresh');
  });

  it('shows a placeholder when the photo fails to load', () => {
    renderViewer();

    fireEvent.error(screen.getByRole('img', { name: 'Lanterns' }));

    expect(screen.getByTestId('media-placeholder')).toBeInTheDocument();
  });

  it('renders the actions slot for the media on screen', async () => {
    const user = userEvent.setup();
    renderViewer({ renderActions: (m) => <button type="button">Tidy {m.media_id}</button> });

    expect(screen.getByRole('button', { name: 'Tidy p1' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Tidy v1' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
  });

  it('never signs a preview, or loads an original, while only photos are on screen', async () => {
    const { container } = renderViewer();

    await act(async () => undefined);

    expect(signMediaPaths).not.toHaveBeenCalled();
    expect(container.ownerDocument.body.innerHTML).not.toMatch(/original/);
  });
});

describe('MediaViewer video', () => {
  const openVideo = async () => {
    const view = renderViewer({ startIndex: 1 });
    const el = await waitFor(() => {
      const found = document.querySelector('video');
      expect(found).not.toBeNull();
      return found as HTMLVideoElement;
    });
    return { ...view, el };
  };

  it('plays the signed preview inline, with controls and no autoplay', async () => {
    const { el } = await openVideo();

    expect(signMediaPaths).toHaveBeenCalledWith([PREVIEW]);
    expect(el).toHaveAttribute('src', 'https://signed.test/preview-1');
    expect(el).toHaveAttribute('playsinline');
    expect(el).toHaveAttribute('controls');
    expect(el.autoplay).toBe(false);
    expect(el).not.toHaveAttribute('autoplay');
    expect(el).toHaveAttribute('poster', 'https://signed.test/t1/v1/display.jpg');
  });

  it('pauses the video when the next item is chosen, and the next item does not play it', async () => {
    const user = userEvent.setup();
    await openVideo();
    pause.mockClear();

    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(pause).toHaveBeenCalled();
    expect(document.querySelector('video')).toBeNull();
    expect(screen.getByRole('img', { name: 'Photo 3 of Drone show' })).toBeInTheDocument();
  });

  it('pauses and unmounts the video when the viewer closes', async () => {
    const { el, unmount } = await openVideo();
    pause.mockClear();

    unmount();

    expect(pause).toHaveBeenCalled();
    expect(el.isConnected).toBe(false);
    expect(document.querySelector('video')).toBeNull();
  });

  it('re-signs once when the preview fails, and resumes at the same position', async () => {
    signMediaPaths.mockResolvedValueOnce({ [PREVIEW]: 'https://signed.test/preview-1' });
    signMediaPaths.mockResolvedValueOnce({ [PREVIEW]: 'https://signed.test/preview-2' });
    const { el } = await openVideo();
    let position = 42;
    Object.defineProperty(el, 'currentTime', {
      configurable: true,
      get: () => position,
      set: (value: number) => {
        position = value;
      },
    });

    fireEvent.error(el);

    await waitFor(() => expect(el).toHaveAttribute('src', 'https://signed.test/preview-2'));
    expect(signMediaPaths).toHaveBeenCalledTimes(2);
    // A reload starts from zero until the position is put back.
    position = 0;
    fireEvent.loadedMetadata(el);
    expect(position).toBe(42);
  });

  it('gives up with a plain message after the one re-sign fails too', async () => {
    signMediaPaths.mockResolvedValueOnce({ [PREVIEW]: 'https://signed.test/preview-1' });
    signMediaPaths.mockResolvedValueOnce({ [PREVIEW]: 'https://signed.test/preview-2' });
    const { el } = await openVideo();

    fireEvent.error(el);
    await waitFor(() => expect(el).toHaveAttribute('src', 'https://signed.test/preview-2'));
    fireEvent.error(el);

    expect(await screen.findByText(/can't be played right now/)).toBeInTheDocument();
    expect(signMediaPaths).toHaveBeenCalledTimes(2);
  });

  it('says so when the preview could not be signed', async () => {
    signMediaPaths.mockResolvedValue({});
    renderViewer({ startIndex: 1 });

    expect(await screen.findByText(/can't be played right now/)).toBeInTheDocument();
    expect(document.querySelector('video')).toBeNull();
  });
});

describe('MediaViewer from the strip', () => {
  it('moves focus into the dialog, keeps Tab inside it, and gives focus back to the thumbnail', async () => {
    const user = userEvent.setup();
    renderStrip();
    const thumb = screen.getByRole('button', { name: 'Lanterns' });

    await user.click(thumb);
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 8; i += 1) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(thumb).toHaveFocus();
  });

  it('returns focus to the thumbnail of the item last viewed', async () => {
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'Lanterns' }));
    await user.keyboard('{ArrowRight}{ArrowRight}');
    await user.keyboard('{Escape}');

    expect(screen.getByRole('button', { name: 'Photo 3 of Drone show' })).toHaveFocus();
  });

  it('pauses and removes a playing video when the viewer is closed', async () => {
    const user = userEvent.setup();
    renderStrip();

    await user.click(screen.getByRole('button', { name: 'The finale, video, 1:15' }));
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
    pause.mockClear();
    await user.keyboard('{Escape}');

    expect(pause).toHaveBeenCalled();
    expect(document.querySelector('video')).toBeNull();
  });

  it('steps back to the last item when the one on screen is removed from the end', () => {
    const { rerender } = renderViewer({ startIndex: 2 });
    expect(screen.getByText('3 of 3')).toBeInTheDocument();

    rerender(<MediaViewer items={items.slice(0, 2)} onClose={vi.fn()} startIndex={2} title="Drone show" urls={urls} />);

    expect(screen.getByRole('dialog', { name: 'Drone show' })).toBeInTheDocument();
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  it('opens at the thumbnail that was pressed', async () => {
    renderStrip();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Photo 3 of Drone show' }));

    expect(screen.getByText('3 of 3')).toBeInTheDocument();
  });
});
