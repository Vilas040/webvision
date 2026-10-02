// Shared Framer Motion `viewport` config for every scroll-triggered
// reveal on the landing page (feature cards, how-it-works steps/line,
// footer credit block) - `once: false` is what makes them replay on
// every pass, not just the first time, same as PrivacyCounter.jsx's own
// viewport={{ once: false, amount: 0.4 }} already does (no margin there
// either - this mirrors it at a slightly lower amount so multi-element
// groups like the bento grid don't need to be nearly a third in view
// before they start revealing).
//
// A negative-margin "give exit a buffer so it can't flicker" approach
// was tried here first, but it backfires for anything pinned at the very
// end of the page (the footer): shrinking the viewport's bottom edge
// excludes that trailing band from counting as "in view" at all, and
// since the page can't scroll any further to compensate, the footer's
// reveal would simply never fire. Plain `amount` (no margin) is what
// PrivacyCounter already uses successfully, so every scroll reveal on
// this page follows the same, proven rule.
export const SCROLL_REVEAL_VIEWPORT = { once: false, amount: 0.25 };
