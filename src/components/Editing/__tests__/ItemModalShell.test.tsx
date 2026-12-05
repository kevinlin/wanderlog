import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ItemModalShell } from '../ItemModalShell';

const shell = (isOpen: boolean) => (
  <ItemModalShell isOpen={isOpen} onClose={vi.fn()} onSubmit={vi.fn()} title="Edit stop">
    <input aria-label="Name" />
  </ItemModalShell>
);

const form = () => screen.getByRole('heading', { name: 'Edit stop' }).closest('form') as HTMLFormElement;

describe('ItemModalShell focus entry', () => {
  it('focuses the form itself when it opens', () => {
    render(shell(true));

    expect(form()).toHaveFocus();
    expect(form()).toHaveAttribute('tabindex', '-1');
  });

  // A phone keyboard that pops up the moment the dialog opens covers the form.
  it('leaves the first field unfocused', () => {
    render(shell(true));

    expect(screen.getByLabelText('Name')).not.toHaveFocus();
  });

  it('focuses the form when a mounted shell is opened later', () => {
    const { rerender } = render(shell(false));
    expect(screen.queryByRole('heading', { name: 'Edit stop' })).not.toBeInTheDocument();

    rerender(shell(true));

    expect(form()).toHaveFocus();
  });
});
