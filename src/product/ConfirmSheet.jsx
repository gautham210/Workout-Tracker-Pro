import { useId } from 'react';
import Sheet from './Sheet';

// In-app replacement for window.confirm: a bottom sheet with one confirm and one cancel action.
export default function ConfirmSheet({ title, body, confirmLabel, onConfirm, onCancel, danger = false }) {
  const titleId = useId();
  const bodyId = useId();
  return (
    <Sheet className="more-sheet confirm-sheet" role="alertdialog" ariaLabelledBy={titleId} ariaDescribedBy={bodyId} onClose={onCancel}>
      <h2 id={titleId}>{title}</h2>
      <p id={bodyId}>{body}</p>
      <button
        type="button"
        className={`primary-action ${danger ? 'is-danger' : ''}`}
        data-autofocus={!danger ? 'true' : undefined}
        autoFocus={!danger}
        onClick={onConfirm}
      >
        {confirmLabel}
      </button>
      <button
        type="button"
        className="text-action"
        data-autofocus={danger ? 'true' : undefined}
        autoFocus={danger}
        onClick={onCancel}
      >
        Cancel
      </button>
    </Sheet>
  );
}
