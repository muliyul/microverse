import type { Random } from './types';

/**
 * A small and fast pseudo random number generator, the same seed always gives the same sequence.
 * Not suitable for cryptography.
 *
 * @param seed a 32 bit integer, random by default
 */
export function mulberry32(seed: number = Math.random() * 0x100000000): Random {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
    };
}
