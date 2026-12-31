//Shared by the page and its workers
export const engines = ['js', 'wasm', 'gpu'] as const;
export type Engine = typeof engines[number];
export const names: Record<Engine, string> = {js: 'JavaScript', wasm: 'WebAssembly', gpu: 'WebGPU'};

export const targets = {
    sine: (x: number) => Math.sin(3 * x),
    bell: (x: number) => 1.6 * Math.exp(-8 * x * x) - .8,
    step: (x: number) => Math.tanh(12 * x),
    zigzag: (x: number) => 1 - 4 * Math.abs(((x + 1) * .75) % 1 - .5)
};
export type Target = keyof typeof targets;

export interface RaceOptions {
    target: Target;
    points: number;
    population: number;
    /** All of them a little at a time, or each until it is done. */
    order: 'turns' | 'sequence';
}

/** How each of them is doing after the same time. */
export interface Lane {
    engine: Engine;
    generation: number;
    /** The root mean square error of the leader. */
    error: number;
    leader: number[];
    /** Some of the population. */
    others: number[][];
}

export interface RaceUpdate {
    /** From 0 to 1. */
    progress: number;
    /** The one that is running, when it is one after the other. */
    running?: Engine;
    lanes: Lane[];
    done: boolean;
}

export type RaceMessage = {update: RaceUpdate} | {error: string};
