/// <reference lib="dom" />
import type {FitnessBatchFn} from '../src';

/**
 * Compiled from `assembly/formula-fitter.ts`, and embedded so that it loads the same way in node and in browsers:
 * npx -p assemblyscript@0.28.21 asc example/assembly/formula-fitter.ts -O3 --runtime stub --enable simd -o fitness.wasm
 * base64 -i fitness.wasm
 */
const wasm = [
    'AGFzbQEAAAABCgFgBX9/f39/AXwDAgEABQMBAAAHFAIHZml0bmVzcwAABm1lbW9yeQIACqgCAaUCAwR7An8BfCAAIAJBfnFBA3Rq',
    'IQoDQCAAIApJBEAgAP0ABAAhByAB/QAEACEI/QwAAAAAAAAAAAAAAAAAAAAAIQYgBEEBayEJA0AgCUEATgRAIAYgB/3yASADIAlB',
    'A3Rq/QoDAP3wASEGIAlBAWshCQwBCwsgBSAGIAj98QEiBSAF/fIB/fABIQUgAEEQaiEAIAFBEGohAQwBCwsgBf0hACAF/SEBoCEL',
    'IAJBAXEEfCAA/V0DACEGIAH9XQMAIQf9DAAAAAAAAAAAAAAAAAAAAAAhBSAEQQFrIQADQCAAQQBOBEAgBSAG/fIBIAMgAEEDdGr9',
    'CgMA/fABIQUgAEEBayEADAELCyALIAUgB/3xASIFIAX98gH9IQCgBSALCyAEt6Ofmgs='
].join('');

interface Exports {
    memory: WebAssembly.Memory;
    fitness(xs: number, ys: number, nPoints: number, genes: number, length: number): number;
}

/** The fitness of the formula fitter in WebAssembly, with the same 64 bit floats that JavaScript has. */
export default async function (target: [number, number][]): Promise<FitnessBatchFn<number>> {
    let bytes = Uint8Array.from(atob(wasm), c => c.charCodeAt(0));
    let {instance} = await WebAssembly.instantiate(bytes);
    let {memory, fitness} = instance.exports as unknown as Exports;

    //The memory has every x, then every y, then the genes of one chromosome at a time
    let nPoints = target.length;
    let ys = nPoints * Float64Array.BYTES_PER_ELEMENT;
    let genes = 2 * ys;
    let floats = new Float64Array(memory.buffer);
    let reserve = (length: number) => {
        let missing = genes + length * Float64Array.BYTES_PER_ELEMENT - memory.buffer.byteLength;
        if (missing > 0) {
            memory.grow(Math.ceil(missing / 0x10000));
            //Growing detaches the previous buffer
            floats = new Float64Array(memory.buffer);
        }
    };
    reserve(0);
    target.forEach(([x, y], i) => {
        floats[i] = x;
        floats[nPoints + i] = y;
    });

    return chromosomes => chromosomes.map(dna => {
        reserve(dna.length);
        for (let i = 0; i < dna.length; i++)
            floats[2 * nPoints + i] = dna[i];
        return fitness(0, ys, nPoints, genes, dna.length);
    });
}
