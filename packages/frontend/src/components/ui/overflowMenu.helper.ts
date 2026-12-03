/**
 * Pure geometry and keyboard navigation helpers for OverflowMenu.
 */

export function shouldMenuOpenUpward(params: {
  containerRect: { top: number; bottom: number };
  scrollParentRect?: { bottom: number } | null;
  viewportHeight: number;
  itemCount: number;
}): boolean {
  const spaceBelow = params.viewportHeight - params.containerRect.bottom;
  const spaceAbove = params.containerRect.top;
  const containerSpaceBelow = params.scrollParentRect
    ? params.scrollParentRect.bottom - params.containerRect.bottom
    : spaceBelow;

  const estimatedHeight = Math.max(120, params.itemCount * 36);
  const hasEnoughBelow = spaceBelow >= estimatedHeight && containerSpaceBelow >= estimatedHeight;
  return !hasEnoughBelow && (spaceAbove > spaceBelow || spaceAbove >= estimatedHeight);
}

export function getNextMenuFocusIndex(
  key: string,
  currentIndex: number,
  enabledCount: number,
): number | null {
  if (enabledCount <= 0) return null;
  if (key === 'ArrowDown') {
    return currentIndex < enabledCount - 1 ? currentIndex + 1 : 0;
  }
  if (key === 'ArrowUp') {
    return currentIndex > 0 ? currentIndex - 1 : enabledCount - 1;
  }
  if (key === 'Home') return 0;
  if (key === 'End') return enabledCount - 1;
  return null;
}
