// Where the extension's message goes on screen: never over Proton's editor if
// it can help it. Measured live (2026-12-14, 1500 × 913): centred at the
// bottom, it covered the full editor's "Save" button for the dozen seconds
// "Tixeo meeting added" stays, so that saving waited for it to go.
//
// Pure: the screen, what to keep clear, the message's size in, a corner out.

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Placement {
  readonly x: 'left' | 'center' | 'right';
  readonly y: 'top' | 'bottom';
  /** Narrower than the message's own width, to fit beside the editor; absent: its own. */
  readonly width?: number;
}

/** Below this, a message is too cramped: better over the editor's header. */
export const MIN_WIDTH = 300;

/** Distance from the screen's edges. */
export const EDGE = { side: 16, bottom: 24, top: 16 } as const;

/** In order of preference: where it has always been first. */
const CANDIDATES: readonly Placement[] = [
  { x: 'center', y: 'bottom' },
  { x: 'left', y: 'bottom' },
  { x: 'right', y: 'bottom' },
  { x: 'center', y: 'top' },
  { x: 'left', y: 'top' },
  { x: 'right', y: 'top' },
];

/** The message's box at a placement. */
export function boxAt(place: Placement, screen: { width: number; height: number }, size: { width: number; height: number }): Box {
  const left =
    place.x === 'left' ? EDGE.side : place.x === 'right' ? screen.width - EDGE.side - size.width : (screen.width - size.width) / 2;
  const top = place.y === 'bottom' ? screen.height - EDGE.bottom - size.height : EDGE.top;
  return { left, top, right: left + size.width, bottom: top + size.height };
}

function overlap(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * The first placement that covers none of `avoid` (Proton's editor, its
 * prompts); failing that, the one covering least of them — at the top rather
 * than over the editor's footer, where its buttons are, when it is a tie.
 */
export function placeToast(
  screen: { width: number; height: number },
  size: { width: number; height: number },
  avoid: readonly Box[],
): Placement {
  let best: Placement = CANDIDATES[0] as Placement;
  let bestCover = Number.POSITIVE_INFINITY;
  for (const candidate of CANDIDATES) {
    const place = fitted(candidate, screen, size, avoid);
    const width = place.width ?? size.width;
    // Narrower, the text wraps on more lines.
    const box = boxAt(place, screen, { width, height: (size.height * size.width) / width });
    const cover = avoid.reduce((sum, obstacle) => sum + overlap(box, obstacle), 0);
    if (cover === 0) return place;
    // Over an editor anyway: its footer (the bottom) matters more than its header.
    const weighted = place.y === 'bottom' ? cover * 2 : cover;
    if (weighted < bestCover) {
      best = place;
      bestCover = weighted;
    }
  }
  return best;
}

/** A side placement narrowed to the room left beside what to avoid, when that is wide enough. */
function fitted(
  place: Placement,
  screen: { width: number; height: number },
  size: { width: number; height: number },
  avoid: readonly Box[],
): Placement {
  if (place.x === 'center' || avoid.length === 0) return place;
  const room =
    place.x === 'left'
      ? Math.min(...avoid.map((obstacle) => obstacle.left)) - 2 * EDGE.side
      : screen.width - Math.max(...avoid.map((obstacle) => obstacle.right)) - 2 * EDGE.side;
  if (room >= size.width || room < MIN_WIDTH) return place;
  return { ...place, width: Math.floor(room) };
}
