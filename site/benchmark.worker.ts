/// <reference lib="dom" />
//Measures once. Each measurement gets a new worker, so that what was optimized for one doesn't affect the next
import {getDevice, measure, type Row} from '../benchmark/formula-fitter';

export type BenchmarkMessage = {row: Row, gpu?: string} | {error: string};

onmessage = async ({data: {points, population}}: MessageEvent<{points: number, population: number}>) => {
    let message: BenchmarkMessage;
    try {
        let gpu = await getDevice().catch(() => undefined);
        message = {row: await measure(gpu?.device, points, population), gpu: gpu?.name};
    } catch (err) {
        message = {error: err instanceof Error ? err.message : String(err)};
    }
    postMessage(message);
};
