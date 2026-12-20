// Shared modal dismissal rule: a press on the backdrop closes the dialog only
// when it starts on the backdrop itself (not on dialog content) and no
// mutation is in flight. Escape handling lives in useDialog.
export function shouldDismissOnBackdrop(event, pending) {
  if (pending || !event) return false;
  if (event.button !== undefined && event.button !== 0) return false;
  return event.target === event.currentTarget;
}
