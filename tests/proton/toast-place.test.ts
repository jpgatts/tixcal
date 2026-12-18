import { describe, expect, it } from 'vitest';
import { boxAt, placeToast } from '../../src/proton/toast-place';

const toast = { width: 440, height: 130 };

describe('placeToast', () => {
  it('stays at the bottom centre when nothing is open', () => {
    expect(placeToast({ width: 1500, height: 913 }, toast, [])).toEqual({ x: 'center', y: 'bottom' });
  });

  it('leaves the full editor’s footer free: the case measured live (1500 × 913)', () => {
    // The editor as on the capture: centred, from the top bar almost to the bottom.
    const editor = { left: 451, top: 49, right: 1049, bottom: 864 };
    const place = placeToast({ width: 1500, height: 913 }, toast, [editor]);
    expect(place.y).toBe('bottom');
    expect(place.x).not.toBe('center');
    const box = boxAt(place, { width: 1500, height: 913 }, { width: place.width ?? toast.width, height: toast.height });
    expect(box.right <= editor.left || box.left >= editor.right).toBe(true);
    // Narrowed to the room beside the editor, still readable.
    expect(place.width).toBeGreaterThanOrEqual(300);
  });

  it('goes to the top when the editor fills the width of a narrow window', () => {
    const editor = { left: 10, top: 200, right: 790, bottom: 900 };
    expect(placeToast({ width: 800, height: 913 }, toast, [editor])).toEqual({ x: 'center', y: 'top' });
  });

  it('covers the editor’s header rather than its footer when it must cover it', () => {
    const editor = { left: 0, top: 0, right: 800, bottom: 913 };
    expect(placeToast({ width: 800, height: 913 }, toast, [editor]).y).toBe('top');
  });

  it('stays clear of the quick-create popover, wherever it opened', () => {
    const popover = { left: 600, top: 500, right: 1000, bottom: 900 };
    const place = placeToast({ width: 1500, height: 913 }, toast, [popover]);
    expect(place).toEqual({ x: 'left', y: 'bottom' });
  });
});
