// Usage events, kept separate from where they are recorded. track() names what happened (no
// personal data: which button, which design); a sink set later sends them to the analytics service.
// Until then events wait in a short queue.
const queue = [];
let sink = null;
export function track(name, props = {}) {
  const e = { name, ...props };
  if (sink) sink(e);
  else if (queue.length < 50) queue.push(e);
}
export function setSink(fn) {
  sink = fn;
  for (const e of queue.splice(0)) fn(e);
}
// buttons whose clicks are worth counting, by id
const CLICKS = {
  foldAll: 'watch_fold', skip: 'skip_fold', tour: 'tour', share: 'share', magicCta: 'magic_open',
  playTrick: 'trick', printNet: 'print', svgFront: 'svg', svgBack: 'svg', search: 'lab_search',
  generate: 'lab_try', turnOver: 'turn_over', magicReset: 'magic_reset',
};
/** Counts clicks on the buttons above, design picks and lab results; design() names what is shown. */
export function watchClicks(design) {
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (CLICKS[b.id]) track(CLICKS[b.id], { design: design() });
    else if (b.closest('#designList')) setTimeout(() => track('design', { design: design() }));
    else if (b.closest('#results')) setTimeout(() => track('lab_load'));
    else if (b.closest('#flexButtons')) track('pinch', { design: design() });
  }, true);
}
