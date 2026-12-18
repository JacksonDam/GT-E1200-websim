import { useEffect, useState } from 'react';
import { sound } from '../sound';

/**
 * The vibrator, as e1200-hle's play window shows it: while the motor runs, the whole phone is
 * drawn one unit to the right and one to the left in turn, a step per frame; still otherwise.
 * Returns the offset in units (phone pixels).
 */
export function useShake(): number {
  const [dx, setDx] = useState(0);
  useEffect(() => {
    let raf = 0, flip = 1;
    const step = () => {
      flip = -flip;
      setDx(flip);
      raf = requestAnimationFrame(step);
    };
    sound.onVibrate((on) => {
      cancelAnimationFrame(raf);
      if (on) raf = requestAnimationFrame(step);
      else setDx(0);
    });
  }, []);
  return dx;
}
