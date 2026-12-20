import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

interface Petal {
  x: number;
  y: number;
  size: number;
  speedY: number;
  speedX: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  rot: number;
  rotSpeed: number;
  flipPhase: number;
  flipSpeed: number;
  tiltPhase: number;
  tiltSpeed: number;
  depth: number;
  alpha: number;
  paletteIndex: number;
  vxPush: number;
  vyPush: number;
}

const LIGHT_PALETTES = [
  { tip: '#ff8fb8', mid: '#ffc0d6', base: '#fff1f6', edge: 'rgba(229, 98, 146, 0.24)' },
  { tip: '#f97ba9', mid: '#ffb4cf', base: '#ffeaf2', edge: 'rgba(218, 88, 136, 0.22)' },
  { tip: '#ffa8c8', mid: '#ffd3e3', base: '#fff7fa', edge: 'rgba(232, 118, 158, 0.2)' },
  { tip: '#f7a2be', mid: '#ffccd9', base: '#fff2f5', edge: 'rgba(214, 96, 134, 0.2)' },
];

const DARK_PALETTES = [
  { tip: '#ff9ec2', mid: '#ffcee0', base: '#fff4f8', edge: 'rgba(255, 196, 218, 0.35)' },
  { tip: '#f886b3', mid: '#ffbdd6', base: '#ffeef5', edge: 'rgba(255, 174, 206, 0.32)' },
  { tip: '#ffb5d1', mid: '#ffdeea', base: '#ffffff', edge: 'rgba(255, 218, 232, 0.3)' },
  { tip: '#f4a4c4', mid: '#ffd4e6', base: '#fff6fa', edge: 'rgba(255, 204, 224, 0.32)' },
];

const DISTRACTION_FREE_PATTERNS = [/^\/exam\/[^/]+\/take$/, /^\/exam\/[^/]+\/essay$/];

function createPetal(width: number, height: number, scatterY: boolean): Petal {
  const depth = 0.45 + Math.random() * 0.55;
  const size = (6.5 + Math.random() * 8.5) * (0.65 + depth * 0.5);
  return {
    x: Math.random() * (width + 120) - 60,
    y: scatterY ? Math.random() * height : -size * 2 - Math.random() * height * 0.25,
    size,
    speedY: (28 + Math.random() * 26) * (0.55 + depth * 0.65),
    speedX: (8 + Math.random() * 14) * (0.5 + depth * 0.6),
    swayAmp: (14 + Math.random() * 22) * (0.6 + depth * 0.45),
    swayFreq: 0.7 + Math.random() * 0.9,
    swayPhase: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 1.45,
    flipPhase: Math.random() * Math.PI * 2,
    flipSpeed: 0.9 + Math.random() * 1.35,
    tiltPhase: Math.random() * Math.PI * 2,
    tiltSpeed: 0.6 + Math.random() * 0.9,
    depth,
    alpha: (0.45 + depth * 0.47) * (0.85 + Math.random() * 0.15),
    paletteIndex: Math.floor(Math.random() * LIGHT_PALETTES.length),
    vxPush: 0,
    vyPush: 0,
  };
}

function drawSakuraPetal(
  ctx: CanvasRenderingContext2D,
  size: number,
  palette: (typeof LIGHT_PALETTES)[number],
) {
  // Real cherry blossom petal silhouette: rounded lobes with signature top V-notch
  ctx.beginPath();
  ctx.moveTo(0, size * 0.78);
  ctx.bezierCurveTo(
    -size * 0.68,
    size * 0.36,
    -size * 0.76,
    -size * 0.52,
    -size * 0.18,
    -size * 0.88,
  );
  ctx.quadraticCurveTo(-size * 0.06, -size * 0.92, 0, -size * 0.66);
  ctx.quadraticCurveTo(size * 0.06, -size * 0.92, size * 0.18, -size * 0.88);
  ctx.bezierCurveTo(
    size * 0.76,
    -size * 0.52,
    size * 0.68,
    size * 0.36,
    0,
    size * 0.78,
  );
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, size * 0.75, 0, -size * 0.85);
  grad.addColorStop(0, palette.base);
  grad.addColorStop(0.55, palette.mid);
  grad.addColorStop(1, palette.tip);

  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 0.6;
  ctx.strokeStyle = palette.edge;
  ctx.stroke();

  // Subtle center rib highlight for depth
  ctx.beginPath();
  ctx.moveTo(0, size * 0.62);
  ctx.quadraticCurveTo(size * 0.04, 0, 0, -size * 0.5);
  ctx.lineWidth = 0.55;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.stroke();
}

export function CherryBlossomOverlay() {
  const location = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isDisabledRoute = DISTRACTION_FREE_PATTERNS.some((re) => re.test(location.pathname));
  const isDarkShareRoute = /^\/teacher\/exams\/[^/]+\/share$/.test(location.pathname);

  useEffect(() => {
    if (isDisabledRoute) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const targetCount = () => Math.min(52, Math.max(24, Math.round(width / 30)));
    const petals: Petal[] = Array.from({ length: targetCount() }, () =>
      createPetal(width, height, true),
    );

    const handleResize = () => {
      resize();
      const desired = targetCount();
      while (petals.length < desired) {
        petals.push(createPetal(width, height, true));
      }
      if (petals.length > desired) {
        petals.length = desired;
      }
    };

    const pointer = { x: -9999, y: -9999, active: false };
    const handlePointerMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const handlePointerLeave = () => {
      pointer.active = false;
    };

    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let paused = document.hidden;

    const tick = (now: number) => {
      if (paused) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const useDarkPalette =
        isDarkShareRoute || document.documentElement.classList.contains('dark');
      const palettes = useDarkPalette ? DARK_PALETTES : LIGHT_PALETTES;

      // Global gentle spring breeze that ebbs and flows
      const breeze = Math.sin(elapsed * 0.36) * 20 + Math.sin(elapsed * 0.13) * 10 + 14;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < petals.length; i += 1) {
        const p = petals[i];
        p.swayPhase += p.swayFreq * dt;
        p.rot += p.rotSpeed * dt;
        p.flipPhase += p.flipSpeed * dt;
        p.tiltPhase += p.tiltSpeed * dt;

        // Subtle cursor breeze repulsion
        if (pointer.active) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 1 && distSq < 90 * 90) {
            const dist = Math.sqrt(distSq);
            const force = ((90 - dist) / 90) * 65 * p.depth;
            p.vxPush += (dx / dist) * force * dt * 2.2;
            p.vyPush += (dy / dist) * force * dt * 1.4;
          }
        }

        // Exponential damping for push velocity
        const damping = Math.pow(0.08, dt);
        p.vxPush *= damping;
        p.vyPush *= damping;

        const swayVel = Math.cos(p.swayPhase) * p.swayAmp;
        p.x += (p.speedX + breeze * (0.45 + p.depth * 0.55) + swayVel + p.vxPush) * dt;
        p.y += (p.speedY + p.vyPush) * dt;

        // Wrap horizontally or recycle at bottom
        if (p.y > height + p.size * 2.5) {
          const fresh = createPetal(width, height, false);
          petals[i] = fresh;
          continue;
        }
        if (p.x > width + 70) {
          p.x = -50;
        } else if (p.x < -70) {
          p.x = width + 50;
        }

        const scaleX = Math.cos(p.flipPhase);
        const scaleY = 0.76 + Math.sin(p.tiltPhase) * 0.24;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(scaleX, scaleY);
        ctx.globalAlpha = p.alpha;
        drawSakuraPetal(ctx, p.size, palettes[p.paletteIndex]);
        ctx.restore();
      }

      frameId = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      paused = document.hidden;
      if (!paused) {
        lastTime = performance.now();
        frameId = requestAnimationFrame(tick);
      } else {
        cancelAnimationFrame(frameId);
      }
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    document.addEventListener('visibilitychange', handleVisibility);

    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isDisabledRoute, isDarkShareRoute]);

  if (isDisabledRoute) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-30 pointer-events-none select-none"
    />
  );
}
