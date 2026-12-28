/* ═══════════════════════════════════════════
   SIGN-IN SCENE — A small kanban board in CSS 3D
   Vertex KANBAN System

   Decoration only (aria-hidden): every block is a real box with a
   front, side and bottom face, in plain CSS transforms. It follows
   the pointer a little, and stands still with reduced motion.
   ═══════════════════════════════════════════ */

const SignInScene = (() => {
  const box = (cls, inner = '') => `<div class="box ${cls}"><i class="face front">${inner}</i><i class="face side"></i><i class="face foot"></i></div>`;
  /** A box seen from every side, for the pieces that turn over. */
  const solid = (cls, inner = '') => `<div class="box ${cls}"><i class="face front">${inner}</i><i class="face side"></i><i class="face foot"></i><i class="face right"></i><i class="face top"></i><i class="face back"></i></div>`;
  const lines = '<b></b><b class="short"></b>';
  const column = (name, cards) => box(`col ${name}`) + cards.map(c => box(`card ${name} ${c}`, lines)).join('');

  /** The board itself; the How to Use tour opens and closes on it too. */
  const markup = () => `<div class="scene-world">
      ${box('slab')}
      ${column('c1', ['r1', 'r2'])}${column('c2', ['r1'])}${column('c3', ['r1', 'r2'])}
      ${solid('card mover', lines)}
      ${solid('token', '✓')}
    </div>`;

  function init(el) {
    if (!el) return;
    el.innerHTML = markup();
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const world = el.firstElementChild;
    let frame = null;
    window.addEventListener('pointermove', e => {
      if (frame || calm.matches || e.pointerType === 'touch' || !el.offsetParent) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        world.style.setProperty('--px', (e.clientX / window.innerWidth - 0.5).toFixed(3));
        world.style.setProperty('--py', (e.clientY / window.innerHeight - 0.5).toFixed(3));
      });
    }, { passive: true });
  }

  return { init, markup };
})();
