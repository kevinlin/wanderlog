import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../ConfirmDialog';

describe('ConfirmDialog focus entry', () => {
  // Cancel is the safe default for a destructive confirm: a stray Enter keeps the item.
  it('focuses Cancel when it opens, not the destructive action', () => {
    render(
      <ConfirmDialog confirmLabel="Delete" message="This cannot be undone." onCancel={vi.fn()} onConfirm={vi.fn()} title="Delete trip" />
    );

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Delete' })).not.toHaveFocus();
  });
});
