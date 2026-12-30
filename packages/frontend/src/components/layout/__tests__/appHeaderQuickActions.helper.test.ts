import { describe, expect, it, vi } from 'vitest';
import {
  OPEN_CREATE_GRN_EVENT,
  consumeOpenCreateGrnEvent,
  consumePendingOpenCreateGrn,
  triggerInwardQuickAction,
} from '../appHeaderQuickActions.helper';

describe('appHeaderQuickActions.helper (Next.js 15 hydration fallback)', () => {
  it('opens modal in place without router navigation when /grns listener consumes event', () => {
    const target = new EventTarget();
    const push = vi.fn();
    let opened = false;
    target.addEventListener(OPEN_CREATE_GRN_EVENT, (ev) => {
      consumeOpenCreateGrnEvent(ev);
      opened = true;
    });

    const handledInPlace = triggerInwardQuickAction({
      pathname: '/grns',
      canCreateGrn: true,
      target,
      push,
    });

    expect(handledInPlace).toBe(true);
    expect(opened).toBe(true);
    expect(consumePendingOpenCreateGrn()).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('queues pending create intent and falls back to /grns?action=create when /grns listener has not hydrated yet', () => {
    const target = new EventTarget();
    const push = vi.fn();

    const handledInPlace = triggerInwardQuickAction({
      pathname: '/grns',
      canCreateGrn: true,
      target,
      push,
    });

    expect(handledInPlace).toBe(false);
    expect(push).toHaveBeenCalledWith('/grns?action=create');
    expect(consumePendingOpenCreateGrn()).toBe(true);
    expect(consumePendingOpenCreateGrn()).toBe(false);
  });

  it('routes non-/grns pages directly based on grn:create permission', () => {
    const target = new EventTarget();
    const push = vi.fn();

    triggerInwardQuickAction({ pathname: '/deliveries', canCreateGrn: false, target, push });
    expect(push).toHaveBeenCalledWith('/grns');
    expect(consumePendingOpenCreateGrn()).toBe(false);
  });
});
