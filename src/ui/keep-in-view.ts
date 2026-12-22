const LOOK_AGAIN_MS = 200;
const EDGE = 16;
/** The corner of the window is left to the notice with Undo, which the page around the frame shows there. */
const ABOVE_NOTICE = 104;

/**
 * Keeps LocalApply's corner in the part of this frame that is on screen, for as long as the box is shown. A frame
 * isn't told how far the page around it is scrolled, and its own corner can be far below the screen; what an
 * IntersectionObserver reports is cut to the window, also in a frame of another site.
 */
export function keepInView(host: HTMLElement, box: HTMLElement): void {
  const frame = document.createElement('div');
  frame.style.cssText = 'position: fixed; inset: 0; visibility: hidden; pointer-events: none;';
  host.shadowRoot!.append(frame);
  const observer = new IntersectionObserver((entries) => {
    const { intersectionRect: seen, boundingClientRect: all } = entries.at(-1)!;
    if (!seen.width || !seen.height) return;
    const room = seen.height - box.offsetHeight - EDGE;
    host.style.bottom = `${all.bottom - seen.bottom + Math.max(EDGE, Math.min(ABOVE_NOTICE, room))}px`;
    host.style.right = `${all.right - seen.right + EDGE}px`;
    box.style.setProperty('--seen', `${seen.height}px`);
  });
  // It speaks up only when the visible share changes, not while a tall frame scrolls past; so it is asked again.
  const look = () => {
    observer.disconnect();
    observer.observe(frame);
  };
  look();
  const timer = setInterval(() => {
    if (box.isConnected) return look();
    clearInterval(timer);
    observer.disconnect();
    frame.remove();
  }, LOOK_AGAIN_MS);
}
