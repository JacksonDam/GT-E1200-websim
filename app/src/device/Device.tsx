import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { phone } from '../mmi/phone';
import type { Key } from '../mmi/keys';
import { widen } from '../gfx/fb';
import { settle } from '../system/clock';
import { QP } from '../system/qp';
import { useShake } from './shake';
import { IMG_H, IMG_W, KEY_BOXES, LCD, NAV, OK, hit, keyFor, lightFactor } from './layout';

/** room under the phone for the keyboard's legend, in CSS px */
const LEGEND_H = 40;

/**
 * The scale: whole device pixels per screen pixel, the largest at which the phone and its legend
 * fit the window (or ?scale=N, in CSS px per screen pixel). The photo is drawn at the size that
 * puts its LCD under the screen, so the screen is always nearest neighbour at a whole scale.
 */
function pickScale(): number {
  const dpr = devicePixelRatio || 1;
  const q = +(QP.get('scale') || 0);
  if (q > 0) return Math.max(1, Math.min(16 * dpr, Math.round(q * dpr)));
  const fit = Math.min((innerWidth - 16) / IMG_W, (innerHeight - LEGEND_H - 16) / IMG_H);
  return Math.max(1, Math.floor((fit * LCD.size * dpr) / 128));
}

function press(k: Key, down: boolean) {
  phone.key(k, down);
  settle();
}

/**
 * The phone: the photo of the GT-E1200 with the screen (the panel's 128 x 128 pixels at a whole
 * number of device pixels each, nearest neighbour, lit as the backlight lights it) over its LCD.
 * Keys work with the mouse or a finger on the photo's keys (held as long as the button is) and
 * the keyboard (the play window's map); a key is released as the phone key it was pressed as.
 */
export function Device() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [k, setK] = useState(pickScale);
  const [down, setDown] = useState<Set<Key>>(new Set());
  const [light, setLight] = useState(0);
  const dx = useShake();

  useEffect(() => {
    const onResize = () => setK(pickScale());
    addEventListener('resize', onResize);
    let mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const onDensity = () => {
      mq.removeEventListener('change', onDensity);
      mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      mq.addEventListener('change', onDensity);
      onResize();
    };
    mq.addEventListener('change', onDensity);
    return () => {
      removeEventListener('resize', onResize);
      mq.removeEventListener('change', onDensity);
    };
  }, []);

  // the screen follows the phone
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const im = ctx.createImageData(128, 128);
    const draw = () => {
      const px = phone.g.px, d = im.data;
      for (let i = 0; i < px.length; i++) {
        const [r, g, b] = widen(px[i]);
        d[4 * i] = r;
        d[4 * i + 1] = g;
        d[4 * i + 2] = b;
        d[4 * i + 3] = 255;
      }
      ctx.putImageData(im, 0, 0);
      setLight(phone.visible() ? lightFactor(phone.light) : 0);
    };
    phone.onChange(draw);
    draw();
  }, []);

  // keyboard
  useEffect(() => {
    const held = new Map<string, Key>();
    const onDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = keyFor(e);
      if (!key) return;
      e.preventDefault();
      if (held.has(e.code)) return;
      held.set(e.code, key);
      setDown((s) => new Set(s).add(key));
      press(key, true);
    };
    const onUp = (e: KeyboardEvent) => {
      const key = held.get(e.code);
      if (!key) return;
      held.delete(e.code);
      setDown((s) => {
        const n = new Set(s);
        n.delete(key);
        return n;
      });
      press(key, false);
    };
    const onBlur = () => {
      for (const key of held.values()) press(key, false);
      held.clear();
      setDown(new Set());
    };
    addEventListener('keydown', onDown);
    addEventListener('keyup', onUp);
    addEventListener('blur', onBlur);
    return () => {
      removeEventListener('keydown', onDown);
      removeEventListener('keyup', onUp);
      removeEventListener('blur', onBlur);
    };
  }, []);

  // mouse: a press holds the key under it until the button comes up, wherever it is by then
  const mouseKey = useRef<Key | null>(null);
  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const key = hit(((e.clientX - r.left) / r.width) * IMG_W, ((e.clientY - r.top) / r.height) * IMG_H);
    if (!key) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    mouseKey.current = key;
    setDown((s) => new Set(s).add(key));
    press(key, true);
  };
  const release = () => {
    const key = mouseKey.current;
    if (!key) return;
    mouseKey.current = null;
    setDown((s) => {
      const n = new Set(s);
      n.delete(key);
      return n;
    });
    press(key, false);
  };

  // sizes in CSS px, placed on whole device pixels so the screen's pixels stay square
  const dpr = devicePixelRatio || 1;
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  const lcd = (128 * k) / dpr;          // the screen
  const u = lcd / LCD.size;             // per photo pixel
  const w = IMG_W * u, h = IMG_H * u;
  const left = snap(Math.max(0, (innerWidth - w) / 2));
  const top = snap(Math.max(8, (innerHeight - h - LEGEND_H) / 2));
  const sx = snap(LCD.x * u), sy = snap(LCD.y * u), radius = LCD.r * u;
  return (
    <>
      <div style={{ position: 'absolute', left, top, width: w, height: h,
        transform: dx ? `translateX(${(dx * k) / dpr}px)` : undefined }}>
        <img src="assets/device/phone.webp" alt="" draggable={false} width={w} height={h}
          style={{ position: 'absolute', inset: 0, width: w, height: h, pointerEvents: 'none', userSelect: 'none' }} />
        <canvas ref={canvas} width={128} height={128} id="screen"
          style={{ position: 'absolute', left: sx, top: sy, width: lcd, height: lcd, borderRadius: radius,
            imageRendering: 'pixelated', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', left: sx, top: sy, width: lcd, height: lcd, borderRadius: radius,
          background: '#000', opacity: 1 - light, pointerEvents: 'none' }} />
        <svg width={w} height={h} viewBox={`0 0 ${IMG_W} ${IMG_H}`}
          style={{ position: 'absolute', inset: 0, touchAction: 'none', userSelect: 'none' }}
          onPointerDown={onPointerDown} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
          <Pressed down={down} />
        </svg>
      </div>
      <Legend top={top + h + 8} />
    </>
  );
}

/** a soft light over each held key */
function Pressed({ down }: { down: Set<Key> }) {
  const glow = { fill: '#fff', fillOpacity: 0.24, filter: 'url(#press-glow)' };
  const box = (x0: number, y0: number, x1: number, y1: number, inset: number, rx: number, key: string) =>
    <rect key={key} x={x0 + inset} y={y0 + inset} width={x1 - x0 - 2 * inset} height={y1 - y0 - 2 * inset} rx={rx} {...glow} />;
  // the 4-way key's sides: between its outer box and the Confirm key
  const o = { x0: NAV.x0 + 14, y0: NAV.y0 + 14, x1: NAV.x1 - 14, y1: NAV.y1 - 14 };
  const n = { x0: OK.x0 - 6, y0: OK.y0 - 6, x1: OK.x1 + 6, y1: OK.y1 + 6 };
  const side: Partial<Record<Key, string>> = {
    up: `${o.x0},${o.y0} ${o.x1},${o.y0} ${n.x1},${n.y0} ${n.x0},${n.y0}`,
    down: `${o.x0},${o.y1} ${o.x1},${o.y1} ${n.x1},${n.y1} ${n.x0},${n.y1}`,
    left: `${o.x0},${o.y0} ${n.x0},${n.y0} ${n.x0},${n.y1} ${o.x0},${o.y1}`,
    right: `${o.x1},${o.y0} ${n.x1},${n.y0} ${n.x1},${n.y1} ${o.x1},${o.y1}`,
  };
  return (
    <>
      <defs>
        <filter id="press-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation={9} />
        </filter>
      </defs>
      {KEY_BOXES.filter((b) => down.has(b.name)).map((b) => box(b.x0, b.y0, b.x1, b.y1, 16, 40, b.name))}
      {down.has('ok') && box(OK.x0, OK.y0, OK.x1, OK.y1, 8, 30, 'ok')}
      {(['up', 'down', 'left', 'right'] as Key[]).filter((d) => down.has(d)).map((d) =>
        <polygon key={d} points={side[d]} {...glow} />)}
    </>
  );
}

/** the computer's keys, as e1200-hle's play window maps them */
function Legend({ top }: { top: number }) {
  const b = (t: string) => <b style={{ color: '#b4b4bc', fontWeight: 600 }}>{t}</b>;
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top, textAlign: 'center', color: '#7c7c84',
      font: '12px/17px -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif', userSelect: 'none' }}>
      <div>{b('[')} {b(']')} soft keys, {b('Tab')} dial, {b('Esc')} end (hold: power), arrows and {b('Return')}, digits, {b('Shift 8')} *, {b('Shift 3')} #</div>
      <div>{b('C')} charger, {b('I')} a call, {b('O')} far end hangs up, {b('M')} an SMS, {b('S')} one signal bar less, {b('N')} network on/off</div>
    </div>
  );
}
