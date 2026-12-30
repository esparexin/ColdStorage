/** Builds or consumes the cancelable quick-action event for creating a GRN from the header. */
export const OPEN_CREATE_GRN_EVENT = 'open-create-grn';

let pendingOpenCreateGrn = false;

export function consumeOpenCreateGrnEvent(ev: Event): void {
  ev.preventDefault();
  pendingOpenCreateGrn = false;
}

export function consumePendingOpenCreateGrn(): boolean {
  if (!pendingOpenCreateGrn) return false;
  pendingOpenCreateGrn = false;
  return true;
}

export function triggerInwardQuickAction(input: {
  pathname: string | null;
  canCreateGrn: boolean;
  target: EventTarget;
  push: (href: string) => void;
}): boolean {
  if (input.pathname === '/grns') {
    const ev = new CustomEvent(OPEN_CREATE_GRN_EVENT, { cancelable: true });
    const handled = !input.target.dispatchEvent(ev);
    if (handled) return true;
  }
  if (input.canCreateGrn) pendingOpenCreateGrn = true;
  input.push(input.canCreateGrn ? '/grns?action=create' : '/grns');
  return false;
}
