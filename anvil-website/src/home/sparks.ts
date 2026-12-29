/** Forge sparks: one canvas for the whole page, drawn only while there is something to draw. */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  decay: number;
  gravity: number;
  size: number;
  rgb: string;
}

export const CORAL = '255,107,90';
const HOT = '255,225,215';
const MAX_PARTICLES = 400;

let particles: Particle[] = [];
let canvas: HTMLCanvasElement | null = null;
let frame = 0;
let embers = false;

export const prefersCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function draw() {
  frame = 0;
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (embers && Math.random() < 0.3 && particles.length < MAX_PARTICLES) {
    particles.push({
      x: Math.random() * canvas.width,
      y: canvas.height + 5,
      vx: Math.random() - 0.5,
      vy: -1 - Math.random() * 1.8,
      life: 1,
      decay: 0.0045,
      gravity: 0,
      size: 1 + Math.random() * 1.6,
      rgb: CORAL,
    });
  }

  ctx.lineCap = 'round';
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    p.vy += p.gravity;
    p.x += p.vx;
    p.y += p.vy;
    p.life -= p.decay;
    ctx.strokeStyle = `rgba(${p.gravity && p.life > 0.75 ? HOT : p.rgb},${Math.max(p.life, 0)})`;
    ctx.lineWidth = p.size;
    ctx.beginPath();
    ctx.moveTo(p.x - p.vx * 2, p.y - p.vy * 2);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  if (embers || particles.length) start();
}

function start() {
  if (!frame && canvas) frame = requestAnimationFrame(draw);
}

export function mountSparks(element: HTMLCanvasElement): () => void {
  canvas = element;
  const resize = () => {
    element.width = window.innerWidth;
    element.height = window.innerHeight;
  };
  resize();
  window.addEventListener('resize', resize);
  start();
  return () => {
    window.removeEventListener('resize', resize);
    cancelAnimationFrame(frame);
    frame = 0;
    particles = [];
    canvas = null;
  };
}

export function setEmbers(on: boolean): void {
  embers = on && !prefersCalm();
  if (embers) start();
}

/** Throw sparks upwards from a viewport position. */
export function strike(x: number, y: number, count = 110, rgb = CORAL): void {
  if (prefersCalm()) return;
  for (let i = 0; i < count && particles.length < MAX_PARTICLES; i++) {
    const angle = -Math.PI * Math.random();
    const speed = 4 + Math.random() * 15;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 0.012 + Math.random() * 0.022,
      gravity: 0.36,
      size: 1 + Math.random() * 2.2,
      rgb,
    });
  }
  start();
}
