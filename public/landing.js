// one 160px tile of TV noise, shown at 2x; CSS does all the movement
const tile = document.createElement('canvas');
tile.width = tile.height = 160;
const ctx = tile.getContext('2d');
const noise = ctx.createImageData(160, 160);
for (let i = 0; i < noise.data.length; i += 4) {
  const v = Math.random() * 255;
  noise.data.set([v * .86, v * .8, v, 255], i);
}
ctx.putImageData(noise, 0, 0);
document.documentElement.style.setProperty('--static', 'url(' + tile.toDataURL() + ')');

const motionToggle = document.querySelector('.motion-toggle');
motionToggle.addEventListener('click', () => {
  const paused = document.documentElement.classList.toggle('paused');
  motionToggle.setAttribute('aria-pressed', String(paused));
});

// hero rotation: photo, name tag and 3D model change together.
// 3D viewer and models are fetched after the page has loaded, so they are ready before anyone reaches for the frame.
// bump ?v= when a model file changes, so browsers drop the cached one
const slides = [
  { name: 'Speaker', photo: '/assets/speaker.jpg', alt: 'STATIX Speaker: a clear cube speaker with a knurled top dial', model: '/assets/statix_cube.glb?v=3', modelAlt: '3D model of the STATIX Speaker cube. Drag to rotate.' },
  { name: 'Amp', photo: '/assets/amp.jpg', alt: 'STATIX Amp in a clear shell', model: '/assets/statix_amp.glb?v=1', modelAlt: '3D model of the STATIX Amp. Drag to rotate.' },
  { name: 'Stand', photo: '/assets/stand.jpg', alt: 'STATIX Stand in violet acrylic', model: '/assets/statix_stand.glb?v=1', modelAlt: '3D model of the STATIX Stand. Drag to rotate.', distance: '140%' } // tall: the camera sits back so it fits a short screen
];
const frame = document.querySelector('.frame-wrap');
const photo = frame.querySelector('.hero-photo');
const tag = frame.querySelector('.caption-sticker');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let current = 0, wanted = false, dragging = false;

function loadModels() {
  if (slides[0].viewer) return;
  const library = document.createElement('script');
  library.type = 'module';
  library.src = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js';
  document.head.append(library);
  for (const slide of slides) {
    const viewer = slide.viewer = document.createElement('model-viewer');
    viewer.className = 'pop-model';
    viewer.classList.toggle('is-current', slide === slides[current]);
    const attrs = {
      alt: slide.modelAlt,
      'camera-controls': '', 'disable-zoom': '', 'disable-pan': '', 'touch-action': 'pan-y',
      loading: 'eager', 'interaction-prompt': 'none', 'environment-image': 'neutral', exposure: '1.4',
      'camera-orbit': '30deg 72deg ' + (slide.distance || 'auto'), 'max-camera-orbit': 'auto auto ' + (slide.distance || 'auto'), 'rotation-per-second': '40deg', 'auto-rotate-delay': '0'
    };
    for (const [name, value] of Object.entries(attrs)) viewer.setAttribute(name, value);
    viewer.addEventListener('load', () => { slide.ready = true; update(); });
    // if it cannot load (offline, or opened as a file://), the photo simply stays
    viewer.addEventListener('error', event => console.warn('3D ' + slide.name + ' did not load', event.detail));
    frame.append(viewer);
  }
}

const picks = [...document.querySelectorAll('.switcher button')];

function nextSlide() {
  if (showing) return;
  // hold while someone is looking at it, when motion is paused or reduced, and in a background tab
  if (wanted || document.hidden || still() || frame.matches(':focus-visible') || picks.some(pick => pick.matches(':focus-visible'))) return;
  showSlide((current + 1) % slides.length);
}

function still() {
  return reduceMotion.matches || document.documentElement.classList.contains('paused');
}

function restartTurn() {
  clearInterval(turn);
  turn = setInterval(nextSlide, 6000);
}

function showSlide(index) {
  current = index;
  const slide = slides[current];
  picks.forEach((pick, i) => pick.setAttribute('aria-pressed', String(i === current)));
  frame.setAttribute('aria-label', 'STATIX ' + slide.name + '. Focus to view it in 3D; press Escape to close.');
  for (const other of slides) other.viewer?.classList.toggle('is-current', other === slide);
  if (wanted && slide.viewer) fetchModel(slide);
  switchedAt = performance.now();
  throwCard();
}

// card throw: the old photo is flung off left, the new one slams in from the right, then the tag stamps down.
// One throw at a time: picking again does not restart it, or quick picks would yank the card back to the middle over
// and over. The throw under way brings in the latest pick, and one more follows if the pick changed after that.
let thrown = null; // the slide on the card, or on its way there
let throwing = false;
async function throwCard() {
  const card = photo.parentElement;
  const swap = () => {
    thrown = slides[current];
    photo.src = thrown.photo;
    photo.alt = thrown.alt;
    tag.textContent = thrown.name;
  };
  const stop = () => { for (const running of [...card.getAnimations(), ...tag.getAnimations()]) running.cancel(); };
  // paused or reduced motion: a hand-picked product swaps with no animation
  if (still()) { stop(); frame.classList.remove('throwing'); swap(); return; }
  if (throwing) return;
  throwing = true;
  frame.classList.add('throwing');
  try {
    do {
      stop();
      const out = card.animate(
        // solid for most of the flight, so the backing does not show through
        [{ transform: 'rotate(-4deg)', opacity: 1 }, { opacity: 1, offset: .75 }, { transform: 'translateX(-85%) rotate(-30deg) scale(.7)', opacity: 0 }],
        { duration: 280, easing: 'cubic-bezier(.5, 0, 1, .6)', fill: 'forwards' });
      const tagOut = tag.animate({ opacity: [1, 0] }, { duration: 120, fill: 'forwards' });
      await out.finished;
      do {
        swap();
        await photo.decode().catch(() => {}); // a photo that fails to decode must not leave the card off screen
      } while (thrown !== slides[current]);
      out.cancel();
      const landing = card.animate([
        { transform: 'translateX(90%) rotate(24deg) scale(1.3)', opacity: 0 },
        { opacity: 1, offset: .15 },
        { transform: 'translateX(-5%) rotate(-9deg) scale(1.05)', offset: .65 },
        { transform: 'rotate(-4deg)' }
      ], { duration: 480, easing: 'ease-out' });
      // the lavender backing takes the hit
      document.querySelector('.quad').animate(
        { rotate: ['0deg', '-7deg', '4deg', '0deg'], scale: ['1', '1.08', '.97', '1'] },
        { duration: 380, delay: 280, easing: 'ease-out' });
      tagOut.cancel();
      // 'backwards' keeps the tag hidden until its turn to land
      tag.animate(
        [{ transform: 'rotate(28deg) scale(2.4)', opacity: 0 }, { transform: 'rotate(6deg) scale(1)', opacity: 1 }],
        { duration: 320, delay: 360, easing: 'cubic-bezier(.2, 1.5, .4, 1)', fill: 'backwards' });
      await landing.finished;
    } while (thrown !== slides[current]);
  } catch { /* stopped: the motion setting changed under it */ }
  throwing = false;
  frame.classList.remove('throwing');
}
let turn = setInterval(nextSlide, 6000);
picks.forEach((pick, i) => pick.addEventListener('click', () => {
  if (showing || i === current) return;
  release();
  restartTurn(); // the picked product gets a full turn
  showSlide(i);
}));

// a drag may wander off the frame: stay open until the button is let go
frame.addEventListener('pointerdown', event => { if (event.target.classList.contains('pop-model')) dragging = true; });
function endDrag(event) {
  if (!dragging) return;
  dragging = false;
  if (event.pointerType === 'mouse' && !frame.contains(document.elementFromPoint(event.clientX, event.clientY))) release();
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);

function update() {
  const { ready, viewer } = slides[current];
  const show = Boolean(wanted && ready);
  if (show) viewer.toggleAttribute('auto-rotate', !showing && !reduceMotion.matches && !document.documentElement.classList.contains('paused'));
  frame.classList.toggle('popped', show);
}

// a model (up to 5 MB) is downloaded the first time someone reaches for it, not on page load
function fetchModel(slide) {
  if (!slide.viewer.hasAttribute('src')) slide.viewer.setAttribute('src', slide.model);
}

function reach() {
  clearTimeout(hovering);
  if (showing) return;
  loadModels();
  fetchModel(slides[current]);
  wanted = true;
  update();
}

function release() {
  clearTimeout(hovering);
  if (showing) return;
  // a full turn again after looking, so the product does not change the moment the pointer leaves
  if (wanted) restartTurn();
  wanted = false;
  slides[current].viewer?.removeAttribute('auto-rotate'); // no spinning while hidden
  frame.classList.remove('popped');
}

// after the intro (art-flight.js) the product shows itself off: it whirls out of the frame, slows to a gentle turn,
// then whirls faster and faster as it dives back in. Once out it plays to the end, whatever the visitor does.
let showing = false;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const OUT = 900, SLOW = 2000, DIVE = 950, SLOW_SPEED = 35; // ms, ms, ms, degrees a second
const SWALLOWED = .85; // how far through the dive the model is all but inside the picture
const OUT_TURN = 360, END_TURN = 1080; // degrees turned once it is out, and at the end: whole turns, so facing front again

/** Degrees turned, t ms into the show. Both whirls meet the slow turn at its own speed, so nothing jerks. */
function turned(t) {
  const per = SLOW_SPEED / 1000;
  if (t <= OUT) {
    const p = t / OUT, carry = per * OUT;
    return carry * p + (OUT_TURN - carry) * (1 - (1 - p) ** 3);
  }
  if (t <= OUT + SLOW) return OUT_TURN + per * (t - OUT);
  const p = Math.min(1, (t - OUT - SLOW) / DIVE), from = OUT_TURN + per * SLOW, carry = per * DIVE;
  return from + carry * p + (END_TURN - from - carry) * p ** 3;
}
console.assert([[0, 0], [OUT, OUT_TURN], [OUT + SLOW + DIVE, END_TURN]].every(([t, degrees]) => Math.abs(turned(t) - degrees) < 1e-6), 'turned self-check');

// a hop, a moment in the air while the spin builds, then down into the picture
const dive = viewer => viewer.animate([
  { transform: 'none', opacity: 1, visibility: 'visible' },
  { transform: 'translateY(-9%) scale(1.12) rotate(6deg)', opacity: 1, visibility: 'visible', offset: .3 },
  { transform: 'translateY(-7%) scale(1.06) rotate(3deg)', opacity: 1, visibility: 'visible', offset: .6 },
  { transform: 'scale(.45) rotate(-8deg)', opacity: 1, visibility: 'visible', offset: .9 },
  { transform: 'scale(.3) rotate(-12deg)', opacity: 0, visibility: 'visible' }
], { duration: DIVE, easing: 'ease-in-out' });

async function showOff() {
  const slide = slides[0];
  // a slow connection skips it, rather than have the model leap out long after the page has settled
  for (const until = Date.now() + 6000; !slide.ready && Date.now() < until;) await pause(50);
  // not if another product has been picked meanwhile, or the frame has been scrolled past
  if (!slide.ready || slide !== slides[current] || still() || scrollY > 24) return;
  const viewer = slide.viewer;
  wanted = true;
  showing = true;
  viewer.removeAttribute('auto-rotate'); // the visitor may have it popped already
  viewer.style.pointerEvents = 'none'; // no dragging it round meanwhile
  frame.classList.add('popped');
  let started = null, falling = null;
  const finish = () => {
    showing = false;
    viewer.style.pointerEvents = '';
    viewer.resetTurntableRotation(0);
  };
  // the picture stays small and dim until the model is going into it; the name tag stamps on once it has grown back
  const putBack = () => {
    if (!frame.classList.contains('popped')) return;
    frame.classList.remove('popped');
    restartTurn();
    if (!still()) tag.animate(
      [{ transform: 'rotate(28deg) scale(2.4)', opacity: 0 }, { transform: 'rotate(6deg) scale(1)', opacity: 1 }],
      { duration: 320, delay: 360, easing: 'cubic-bezier(.2, 1.5, .4, 1)', fill: 'backwards' }); // 'backwards' hides it until then
  };
  // the angle is set frame by frame: auto-rotate has only one speed
  const step = now => {
    started ??= now;
    const t = now - started;
    // only the motion setting ends it early
    if (still()) { falling?.cancel(); wanted = false; putBack(); finish(); return; }
    if (!falling && t >= OUT + SLOW) {
      wanted = false;
      falling = dive(viewer);
      document.querySelector('.quad').animate({ scale: ['1', '1.08', '.97', '1'] }, { duration: 320, delay: DIVE * SWALLOWED, easing: 'ease-out' });
    }
    if (falling && t >= OUT + SLOW + DIVE * SWALLOWED) putBack();
    viewer.resetTurntableRotation(turned(t) * Math.PI / 180);
    if (t < OUT + SLOW + DIVE) requestAnimationFrame(step); else { putBack(); finish(); }
  };
  requestAnimationFrame(step);
}

// the model is set up under the intro's cover, so it can leap out as soon as that has gone
if (window.statixIntro) {
  loadModels();
  fetchModel(slides[0]);
  window.statixIntro.then(showOff);
}

// waits for load so the models do not slow the first paint; reach() below still covers an early hover
// Next.js runs this script after the window load event, so check readyState too.
if (document.readyState === 'complete') loadModels(); else addEventListener('load', loadModels);

// a hover has to rest a moment before the model leaps out, and longer just after a switch, so the new card is seen to
// land: the pointer crosses the frame on its way to and from the buttons
const HOVER_REST = 150, SWITCH_REST = 800; // ms; a throw takes 760
let hovering, switchedAt = -SWITCH_REST;
frame.addEventListener('pointerenter', event => {
  if (event.pointerType !== 'mouse') return;
  clearTimeout(hovering);
  hovering = setTimeout(reach, Math.max(HOVER_REST, switchedAt + SWITCH_REST - performance.now()));
});
frame.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse' && !dragging) release(); });
frame.addEventListener('pointerup', event => { if (event.pointerType !== 'mouse' && !wanted) reach(); });
document.addEventListener('pointerdown', event => { if (!frame.contains(event.target)) release(); });
frame.addEventListener('focus', () => { if (frame.matches(':focus-visible')) reach(); });
frame.addEventListener('blur', release);
frame.addEventListener('keydown', event => { if (event.key === 'Escape') release(); });

const tapes = document.querySelector('.tape-wrap');
new ResizeObserver(() => document.documentElement.style.setProperty('--tapes', tapes.offsetHeight + 'px')).observe(tapes);

// the hero's starburst, the tapes and the two speckled strips only move while on screen
const onScreen = new IntersectionObserver(entries => {
  for (const entry of entries) entry.target.classList.toggle('offscreen', !entry.isIntersecting);
});
for (const part of [document.querySelector('.starburst-wrap'), tapes, ...document.querySelectorAll('.section.vote, .section.drop')]) onScreen.observe(part);

// below the lineup, each section makes its entrance once, as it is scrolled to. Every piece is held on its first
// frame until then and ends on its own styles, so without the script, or with motion still, it is simply there.
// section: [piece, where it comes from, delay in ms (each further match comes 110 ms later)]
const ENTRANCES = {
  // the manga page is laid out: each panel flies in from its own corner
  '.section.lineup': [
    ['.section-head', { opacity: 0, translate: '0 -70px', scale: '1.12' }, 0],
    ['.panel--amp', { opacity: 0, translate: '-55% -25%', rotate: '-12deg', scale: '1.2' }, 160],
    ['.panel--speaker', { opacity: 0, translate: '60% -35%', rotate: '14deg', scale: '1.2' }, 270],
    ['.panel--stand', { opacity: 0, translate: '-45% 55%', rotate: '10deg', scale: '1.2' }, 380],
    ['.panel--wire', { opacity: 0, translate: '50% 55%', rotate: '-11deg', scale: '1.2' }, 490],
  ],
  '.section.vote': [
    ['.ghost', { opacity: 0, translate: '-35% 0' }, 0],
    ['.vote-panel', { opacity: 0, translate: '0 110px', rotate: '-2.5deg' }, 0],
    ['.title--vote', { opacity: 0, translate: '-110px 0' }, 180],
    ['.status-line', { opacity: 0, translate: '-60px 0' }, 300],
    ['.swatch', { opacity: 0, translate: '0 150px', rotate: '10deg', scale: '1.15' }, 300],
    ['.doodle', { opacity: 0, scale: '2.6', rotate: '24deg' }, 820],
  ],
  '.section.drop': [
    ['.drop-head', { opacity: 0, translate: '-160px 0' }, 0],
    ['.console', { opacity: 0, translate: '0 120px' }, 160],
    ['.countdown .tile', { opacity: 0, scale: '1.7' }, 430],
    ['.stock-bar span', { scale: '0 1', transformOrigin: 'left' }, 850],
    ['.signup', { opacity: 0, translate: '0 50px' }, 720],
  ],
  '.wordmark-wrap': [['.wordmark', { opacity: 0, translate: '0 100%' }, 0]],
};
if (!still()) {
  const waiting = new Map();
  const arrive = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      waiting.get(target).forEach(animation => animation.play());
      waiting.delete(target);
      const title = target.querySelector('.title--lineup, .title--drop');
      if (title && !still()) tuneIn(title);
      arrive.unobserve(target);
    }
  }, { rootMargin: '0px 0px -30% 0px' });
  // the wordmark ends the page, so it can never climb that far up the window
  const arriveLast = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    waiting.get(entry.target)?.forEach(animation => animation.play());
    waiting.delete(entry.target);
    arriveLast.disconnect();
  }, { threshold: .4 });
  for (const [selector, pieces] of Object.entries(ENTRANCES)) {
    const section = document.querySelector(selector);
    waiting.set(section, pieces.flatMap(([piece, from, delay]) => [...section.querySelectorAll(piece)].map((element, i) => {
      const animation = element.animate([from, { offset: 1, ...(from.transformOrigin && { transformOrigin: from.transformOrigin }) }],
        { duration: 640, delay: delay + i * 110, easing: 'cubic-bezier(.2, 1.3, .4, 1)', fill: 'backwards' });
      animation.pause();
      return animation;
    })));
    (selector === '.wordmark-wrap' ? arriveLast : arrive).observe(section);
  }
  // pausing motion shows everything at once
  motionToggle.addEventListener('click', () => {
    if (!still()) return;
    for (const animations of waiting.values()) animations.forEach(animation => animation.finish());
  });
}

/** The title comes in as static and settles into its word from left to right, like a radio finding the station. */
function tuneIn(title) {
  const word = title.textContent, noise = '#%&/<>*+=?!01', started = performance.now();
  title.setAttribute('aria-label', word); // read as the word throughout
  // held at its own width, so the scramble moves nothing around it
  Object.assign(title.style, { width: title.offsetWidth + 'px', whiteSpace: 'nowrap', overflow: 'clip', overflowClipMargin: '20px' });
  const timer = setInterval(() => {
    const settled = Math.floor((performance.now() - started - 260) / 75);
    if (settled >= word.length || still()) {
      clearInterval(timer);
      title.textContent = word;
      title.removeAttribute('aria-label');
      Object.assign(title.style, { width: '', whiteSpace: '', overflow: '', overflowClipMargin: '' });
      return;
    }
    title.textContent = [...word].map((letter, i) => i < settled || letter === ' ' ? letter : noise[Math.floor(Math.random() * noise.length)]).join('');
  }, 50);
}

const tailParts = [document.querySelector('.wordmark-wrap'), document.querySelector('.page > footer')];
const tailSize = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--tail', tailParts.reduce((sum, part) => sum + part.offsetHeight, 0) + 'px');
});
tailParts.forEach(part => tailSize.observe(part));

// sticky menu: scrolling turns the logo into a chip, the surface underneath decides its colours
const dock = document.querySelector('.dock');
const dockbar = document.querySelector('.dockbar');
// open state is set from the pointer type: touch browsers leave :hover stuck on the last tap, so CSS :hover is not used
const noHover = matchMedia('(hover: none)');
const closeMenu = () => dockbar.classList.remove('is-open', 'is-hover');
dockbar.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') dockbar.classList.add('is-hover'); });
dockbar.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') dockbar.classList.remove('is-hover'); });
// touch: the first tap on the logo opens the menu, a second goes to the top, a tap elsewhere closes it
dock.addEventListener('click', event => {
  if (!noHover.matches || !dockbar.classList.contains('is-stuck') || dockbar.classList.contains('is-open')) { dockbar.classList.remove('is-open'); return; }
  event.preventDefault();
  dockbar.classList.add('is-open');
});
for (const link of dockbar.querySelectorAll('a.fan-item')) link.addEventListener('click', () => dockbar.classList.remove('is-open'));
document.addEventListener('pointerdown', event => { if (!dockbar.contains(event.target)) closeMenu(); });
dockbar.addEventListener('keydown', event => { if (event.key === 'Escape') { document.activeElement.blur(); closeMenu(); } });
// listed from back to front: the last match under the logo wins
const surfaces = [...document.querySelectorAll('.section.vote, .vote-panel, .tape-a, .tape-b, .slab, .lineup .section-head, .panel h3, .drop-head, .console, .signup')];
let queued = false;

function toneAt(x, y) {
  let colour = null;
  for (const surface of surfaces) {
    const r = surface.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const rgba = getComputedStyle(surface).backgroundColor.match(/[\d.]+/g).map(Number);
    if (rgba[3] !== 0) colour = rgba;
  }
  return colour && (colour[0] * .299 + colour[1] * .587 + colour[2] * .114) > 130 ? 'light' : 'dark';
}

const pieces = [dock, ...dockbar.querySelectorAll('a.fan-item')];
/** The whole menu wears one colour, picked from what is behind the STATIX chip. */
function paintTones() {
  // the chip's closed middle, so opening the menu (which widens the logo) never changes the answer
  const bar = dockbar.getBoundingClientRect();
  const tone = toneAt(bar.left + 24, bar.top + 24);
  for (const piece of pieces) piece.dataset.tone = tone;
}

const headerNav = document.querySelector('.nav-links');
const headerLinks = [...headerNav.children];
let merged = null, flights = [], formed;

function mergeNav(stuck) {
  if (stuck === merged) return;
  const first = merged === null;
  merged = stuck;
  clearTimeout(formed);
  // no shadow while the chip is still taking shape
  dock.classList.toggle('forming', stuck);
  flights.forEach(ghost => ghost.remove());
  flights = [];
  const show = visible => headerLinks.forEach(link => { link.style.visibility = visible ? '' : 'hidden'; });
  // no flight on page load, with motion paused or reduced, or when the links are already out of view
  if (first || still() || headerNav.getBoundingClientRect().bottom + (stuck ? 0 : scrollY) <= 0) {
    show(!stuck);
    // nothing flies in: the chip is formed once the rest of the word has folded away
    formed = setTimeout(() => dock.classList.remove('forming'), still() ? 0 : 300);
    return;
  }
  show(false);
  headerLinks.forEach((link, i) => {
    const box = link.getBoundingClientRect();
    const top = box.top + scrollY; // its place with the page at the top, so the whole flight is on screen
    const { offsetWidth: width, offsetHeight: height } = link; // unskewed size: the measured box of a slanted button is wider than the button
    const ghost = link.cloneNode(true);
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    // leaving: fixed to the window, so scrolling on cannot drag a copy off course. Coming back: placed on the page itself,
    // so it lands exactly on the real link even if the scroll has not quite reached the top
    const pageY = stuck ? 0 : scrollY;
    Object.assign(ghost.style, { position: stuck ? 'fixed' : 'absolute', left: box.left + (box.width - width) / 2 + 'px', top: top + (box.height - height) / 2 + 'px', width: width + 'px', height: height + 'px', margin: 0, zIndex: 31, whiteSpace: 'nowrap', visibility: 'visible', pointerEvents: 'none', transition: 'none', font: getComputedStyle(link).font });
    document.body.append(ghost);
    flights.push(ghost);
    const rest = getComputedStyle(link).transform === 'none' ? '' : getComputedStyle(link).transform;
    // 34,34 is the middle of the "S" chip
    const inLogo = { transform: `translate(${34 - box.left - box.width / 2}px, ${34 + pageY - top - box.height / 2}px) ${rest} scale(.15)`, opacity: 0 };
    const frames = [{ transform: rest || 'none', opacity: 1 }, { opacity: 1, offset: .75 }, inLogo];
    const flight = ghost.animate(stuck ? frames : [inLogo, { opacity: 1, offset: .25 }, frames[0]],
      { duration: 460, delay: (stuck ? i : headerLinks.length - 1 - i) * 55, easing: 'cubic-bezier(.5, 0, .25, 1)', fill: 'both' });
    flight.onfinish = () => {
      if (!stuck) link.style.visibility = ''; // same frame as the copy leaves, so nothing blinks
      // Log in leaves last: with it merged in, the chip is whole. A copy already called off says nothing
      if (stuck && i === headerLinks.length - 1 && flights.includes(ghost)) dock.classList.remove('forming');
      ghost.remove();
      flights = flights.filter(other => other !== ghost);
    };
  });
  // the chip gives a bump as the last one lands
  if (stuck) dock.animate({ scale: ['1', '1.22', '1'] }, { duration: 260, delay: 460 + (headerLinks.length - 1) * 55 - 90, easing: 'ease-out' });
}

function updateDock() {
  queued = false;
  const stuck = window.scrollY > 24;
  dock.classList.toggle('is-stuck', stuck);
  dockbar.classList.toggle('is-stuck', stuck);
  mergeNav(stuck);
  paintTones();
}

function queueDock() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(updateDock);
}

addEventListener('scroll', queueDock, { passive: true });
addEventListener('resize', queueDock);
// the vote backdrop and the logo's own move change what is underneath without a scroll
document.addEventListener('transitionend', event => {
  if (event.target === dock || event.target === dockbar || event.target.classList.contains('vote')) paintTones();
});
updateDock();

// the opening time and the server clock come from the API below; these are the fallback until it answers
let target = Date.parse('2026-12-20T20:00:00+07:00');
let clockOffset = 0;

function timeParts(ms) {
  const t = Math.max(0, ms);
  const total = Math.floor(t / 1000);
  const pad = n => String(n).padStart(2, '0');
  return [
    pad(Math.floor(total / 86400)),
    pad(Math.floor(total / 3600) % 24),
    pad(Math.floor(total / 60) % 60),
    pad(total % 60)
  ];
}

console.assert(
  JSON.stringify(timeParts(-5)) === '["00","00","00","00"]' && JSON.stringify(timeParts(90061000)) === '["01","01","01","01"]',
  'timeParts self-check'
);

const dDays = document.getElementById('d-days');
const dHours = document.getElementById('d-hours');
const dMin = document.getElementById('d-min');
const dSec = document.getElementById('d-sec');

function renderCountdown() {
  const parts = timeParts(target - (Date.now() + clockOffset));
  [dDays, dHours, dMin, dSec].forEach((digit, i) => {
    if (digit.textContent === parts[i]) return;
    digit.textContent = parts[i];
    if (!still() && !digit.closest('.offscreen')) digit.animate([{ translate: '0 -42%', opacity: 0 }, { offset: 1 }], { duration: 280, easing: 'cubic-bezier(.2, 1.6, .4, 1)' });
  });
}

renderCountdown();
setInterval(renderCountdown, 1000);

// live drop state and stock (FR-014, FR-016). If the server can't be reached, the page keeps what it shows.
const countLabel = document.querySelector('.count-label');
const scheduledLabel = countLabel.innerHTML;
const stockText = document.getElementById('stock-text');
const stockFill = document.querySelector('.stock-bar span');
const liveLabels = { early_access: 'Drop 001 early access is on. Public opening soon', public: 'Drop 001 is live', sold_out: 'Drop 001 is sold out', closed: 'Drop 001 is closed' };
let shownState = 'scheduled';

async function pollDrop() {
  try {
    const response = await fetch('/api/drops/1', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(response.status);
    const drop = await response.json();
    clockOffset = Date.parse(drop.serverNow) - Date.now();
    if (drop.publicAt) target = Date.parse(drop.publicAt);
    renderCountdown();
    // the whole drop: every edition added together
    const size = drop.editions.reduce((sum, edition) => sum + edition.size, 0);
    const left = drop.editions.reduce((sum, edition) => sum + edition.left, 0);
    const text = size + ' units / ' + left + ' left';
    if (stockText.textContent !== text) stockText.textContent = text;
    stockFill.style.width = (size ? left / size * 100 : 0) + '%';
    if (drop.state !== shownState) { // only on a change, so screen readers are left alone otherwise
      shownState = drop.state;
      if (liveLabels[shownState]) countLabel.textContent = liveLabels[shownState];
      else countLabel.innerHTML = scheduledLabel;
    }
  } catch (error) {
    console.warn('Live drop data unavailable', error);
  }
  setTimeout(pollDrop, 3000);
}
pollDrop();

/** Uncovers the word from left to right, like a marker writing it. Skipped when motion should be still. */
function writeIn(word) {
  word.getAnimations().forEach(animation => animation.cancel());
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('paused')) return;
  const letters = word.textContent.length;
  // the spare room above, below and to the sides keeps the marker's tails from being shaved off
  word.animate(
    [{ clipPath: 'inset(-30% 100% -40% -8%)' }, { clipPath: 'inset(-30% -8% -40% -8%)' }],
    // one small hitch per letter, so it reads as strokes rather than a wipe
    { duration: 130 * letters, easing: 'steps(' + letters * 4 + ', end)' },
  );
}

/** Shards fly from where the shell was picked, the card squashes and the panel takes the blow. */
function hit(swatch, event) {
  const box = swatch.getBoundingClientRect();
  // a keyboard pick has no pointer position: burst from the middle of the card
  const x = event.detail ? event.clientX : box.left + box.width / 2;
  const y = event.detail ? event.clientY : box.top + box.height / 2;
  for (let i = 0; i < 14; i++) {
    const shard = document.createElement('i');
    shard.className = 'shard';
    shard.setAttribute('aria-hidden', 'true');
    shard.style.cssText = 'left:' + x + 'px;top:' + y + 'px;background:' + ['#B9A4FF', '#F4F2F8', '#0B0A0F'][i % 3];
    document.body.append(shard);
    const turn = i * (360 / 14) + (i * 47) % 19, far = 130 + (i * 53) % 140;
    const gone = () => shard.remove();
    shard.animate(
      [{ transform: 'rotate(' + turn + 'deg) translateY(-10px) scale(.5)', opacity: 1 },
        { transform: 'rotate(' + turn + 'deg) translateY(-' + far + 'px) scale(' + (1 + (i % 3) * .35) + ')', opacity: 0 }],
      { duration: 520, easing: 'cubic-bezier(.1, .8, .3, 1)', fill: 'forwards' },
    ).finished.then(gone, gone);
  }
  swatch.animate({ scale: ['1', '.9', '1.08', '1'] }, { duration: 360, easing: 'ease-out' });
  swatch.closest('.vote-panel').animate({ translate: ['0 0', '-7px 8px', '6px -5px', '-3px 2px', '0 0'] }, { duration: 300, easing: 'ease-out' });
}

const swatches = Array.from(document.querySelectorAll('.swatch'));
const pickName = document.querySelector('.pick-name');
swatches.forEach(button => {
  button.addEventListener('click', event => {
    if (button.getAttribute('aria-pressed') !== 'true' && !still()) hit(button, event);
    swatches.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    pickName.textContent = button.dataset.name;
    button.closest('.vote').dataset.pick = button.dataset.name;
    writeIn(pickName);
  });
});

const form = document.getElementById('signup-form');
const email = document.getElementById('email');
const formError = document.getElementById('form-error');
const submit = document.getElementById('submit-signal');
const success = document.getElementById('signup-success');
const formStatus = document.getElementById('form-status');
const fine = document.getElementById('signup-fine');
const consent = document.getElementById('consent');
let busy = false;
let joined = false;

function setError(message, field = email) {
  formError.textContent = message;
  email.removeAttribute('aria-invalid');
  if (message && field === email) email.setAttribute('aria-invalid', 'true');
}

email.addEventListener('input', () => setError(''));
consent.addEventListener('change', () => setError(''));

form.addEventListener('submit', event => {
  event.preventDefault();
  if (busy || joined) return;

  const value = email.value.trim();
  if (!value) {
    setError('Enter your email to tune in.');
    email.focus();
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    setError("That address doesn't look right. Check it.");
    email.focus();
    return;
  }

  if (!consent.checked) {
    setError('Tick the box so we can email you about the drop.', consent);
    consent.focus();
    return;
  }

  setError('');
  busy = true;
  submit.disabled = true;
  email.readOnly = true;
  submit.textContent = 'Tuning in…';
  form.setAttribute('aria-busy', 'true');
  formStatus.textContent = 'Tuning in…';
  send(value);
});

const PROBLEMS = {
  invalid: "That address doesn't look right. Check it.",
  needConsent: 'Tick the box so we can email you about the drop.',
  rateLimited: 'Too many tries. Wait an hour, then try again.',
  unavailable: "Signups are down for a moment. Try again soon.",
};

async function send(value) {
  let problem = "Couldn't reach us. Check your connection and try again.";
  try {
    const response = await fetch('/api/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // the campaign tags on this address, if any, are the signup's source
      body: JSON.stringify({ email: value, consent: consent.checked, marketing: document.getElementById('marketing').checked, source: Object.fromEntries(new URLSearchParams(location.search)) }),
    });
    if (response.ok) problem = '';
    else problem = PROBLEMS[(await response.json().catch(() => ({}))).error] || PROBLEMS.unavailable;
  } catch {}
  busy = false;
  form.removeAttribute('aria-busy');
  if (problem) {
    submit.disabled = false;
    email.readOnly = false;
    submit.textContent = 'Send my signal';
    formStatus.textContent = '';
    setError(problem);
    return;
  }
  joined = true;
  submit.textContent = 'Signal sent';
  fine.hidden = true;
  success.hidden = false;
  success.focus();
  formStatus.textContent = 'Check your inbox to confirm.';
}

// ---- inertia: the wheel pushes the page, which glides to a stop instead of stepping ----
// Wheel only: touch keeps the phone's own momentum, and keys, anchors and the scrollbar stay native (they cancel a glide in progress).
// shortcut: a trackpad has its own momentum, so it gets both; if that feels floaty, skip events with a small deltaY. Off when motion is paused or reduced.
{
  const EASE_MS = 120; // bigger = longer glide
  let target = scrollY, y = scrollY, last = 0, running = false, ours = -1;
  const stop = () => { running = false; };
  const max = () => document.documentElement.scrollHeight - innerHeight;
  function step(now) {
    if (!running) return;
    const dt = Math.min(now - last, 50);
    last = now;
    y += (target - y) * (1 - Math.exp(-dt / EASE_MS));
    if (Math.abs(target - y) < .4) { y = target; running = false; }
    ours = Math.round(y);
    scrollTo({ top: y, behavior: 'instant' });
    if (running) requestAnimationFrame(step);
  }
  addEventListener('wheel', event => {
    if (event.ctrlKey || event.defaultPrevented || still() || !matchMedia('(pointer: fine)').matches) return;
    if (event.target.closest?.('model-viewer, textarea, input, select')) return;
    event.preventDefault();
    if (!running) { y = target = scrollY; last = performance.now(); running = true; requestAnimationFrame(step); }
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    target = Math.max(0, Math.min(max(), target + event.deltaY * unit));
  }, { passive: false });
  // anything else that moves the page (an anchor, a key, the scrollbar) takes over from the glide
  addEventListener('scroll', () => { if (running && Math.abs(scrollY - ours) > 2) stop(); if (!running) y = target = scrollY; }, { passive: true });
  for (const type of ['keydown', 'pointerdown']) addEventListener(type, stop, { capture: true });
}
