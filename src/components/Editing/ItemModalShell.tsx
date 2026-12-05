import { XMarkIcon } from '@heroicons/react/24/outline';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

interface ItemModalShellProps {
  children: React.ReactNode;
  error?: string | null;
  isOpen: boolean;
  isPending?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  // Keeps Save off without the pending label, for a form that can't save right now.
  submitDisabled?: boolean;
  title: string;
}

// Generic editing dialog: title bar, scrollable form body, Save/Cancel footer.
export const ItemModalShell = ({
  title,
  isOpen,
  onClose,
  onSubmit,
  isPending = false,
  submitDisabled = false,
  error,
  children,
}: ItemModalShellProps) => {
  const formRef = useRef<HTMLFormElement>(null);

  // The form, not its first field: a phone keyboard shouldn't pop up on open.
  // Keyed on isOpen because some callers keep the shell mounted while closed.
  useEffect(() => {
    if (isOpen) {
      formRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleBackdropClick = (event: React.MouseEvent) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSubmit();
  };

  // Portaled: a host with backdrop-filter (the activities panel, the to-do sheet) becomes the
  // containing block for fixed descendants and would clip the dialog to itself.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={handleBackdropClick}>
      <form
        className="flex max-h-[90vh] w-full max-w-md flex-col rounded-xl bg-white shadow-xl outline-hidden"
        onSubmit={handleSubmit}
        ref={formRef}
        tabIndex={-1}
      >
        <div className="flex items-center justify-between border-gray-200 border-b px-6 py-4">
          <h2 className="font-bold text-gray-900 text-xl">{title}</h2>
          <button
            aria-label="Close"
            className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            onClick={onClose}
            type="button"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">{children}</div>

        <div className="border-gray-200 border-t px-6 py-4">
          {error && <p className="mb-3 text-red-600 text-sm">{error}</p>}
          <div className="flex justify-end gap-3">
            <button
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-gray-700 transition-colors hover:bg-gray-50"
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button
              className="rounded-lg bg-alpine-teal-deep px-4 py-2 font-medium text-white transition-colors hover:bg-alpine-teal-deep/90 disabled:opacity-50"
              disabled={isPending || submitDisabled}
              type="submit"
            >
              {isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
};
