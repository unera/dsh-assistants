// Pure part of the scrolling tab strip: what the arrows should do, without a DOM.
//
// The rule set is the one `@xmanrui/dsh-im` uses on its settings tabs: the arrows
// exist only while the content is wider than the strip, and each one is disabled at
// the end it would scroll past.

/** Slack in pixels; sub-pixel layout rounds and would flicker the arrows. */
const EPSILON = 1;

/**
 * @param {object} view `{scrollLeft, scrollWidth, clientWidth, contentWidth}`
 * @returns {{overflow: boolean, left: boolean, right: boolean}}
 */
export function scrollState(view = {}) {
  const scrollLeft = Number(view.scrollLeft) || 0;
  const scrollWidth = Number(view.scrollWidth) || 0;
  const clientWidth = Number(view.clientWidth) || 0;
  // Compared against the whole bar, not the strip: the arrows take their own width,
  // and measuring the strip would keep them visible for one more frame forever.
  const contentWidth = Number(view.contentWidth) || scrollWidth;
  return {
    overflow: contentWidth > clientWidth + EPSILON,
    left: scrollLeft > EPSILON,
    right: scrollWidth - clientWidth - scrollLeft > EPSILON
  };
}

/** How far one click scrolls: three quarters of the strip, never a nudge. */
export function scrollStep(clientWidth) {
  return Math.max(80, (Number(clientWidth) || 0) * 0.75);
}

/**
 * The scrollLeft that brings `target` into view inside `strip`, leaving it alone
 * when it is already visible.
 *
 * @param {object} strip `{left, right, scrollLeft}`
 * @param {object} target `{left, right}`
 */
export function revealOffset(strip = {}, target = {}) {
  const scrollLeft = Number(strip.scrollLeft) || 0;
  const left = Number(strip.left) || 0;
  const right = Number(strip.right) || 0;
  const targetLeft = Number(target.left) || 0;
  const targetRight = Number(target.right) || 0;
  if (targetLeft < left) return scrollLeft + (targetLeft - left);
  if (targetRight > right) return scrollLeft + (targetRight - right);
  return scrollLeft;
}
