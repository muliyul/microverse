/// <reference lib="dom" preserve="true" />
//A separate entry (`microverse/webgpu`), so that the library itself doesn't depend on the types of the DOM
import type { Chromosome } from './types';

export type GpuArray = Float32Array | Uint32Array | Int32Array;

export interface GpuFitnessOptions {
    /**
     * WGSL code with a `fn fitness(start: u32, length: u32) -> f32`, called for each of the chromosomes.
     * Its genes are `genes[start]` to `genes[start + length - 1]`.
     */
    wgsl: string;
    /** The type of `genes` in the shader, `f32` by default. */
    genes?: 'f32' | 'u32' | 'i32';
    /**
     * Whatever else the fitness depends on. Each array is available in the shader by its name,
     * as an `array` of `f32`, `u32` or `i32`. It is uploaded once, before the first generation.
     */
    data?: Record<string, GpuArray>;
}

/** A `fitnessBatchFn` for the options of the algorithm. */
export type GpuFitnessBatchFn<G = any> = (chromosomes: Chromosome<G>[]) => Promise<Float32Array>;

const arrayTypes = { f32: Float32Array, u32: Uint32Array, i32: Int32Array };
const workgroupSize = 64;

//The values of GPUBufferUsage, GPUMapMode and GPUShaderStage. Node packages don't define these globals by themselves
const Usage = { MAP_READ: 0x1, COPY_SRC: 0x4, COPY_DST: 0x8, STORAGE: 0x80 };
const MAP_MODE_READ = 0x1;
const STAGE_COMPUTE = 0x4;

function elementType(array: GpuArray): string {
    return array instanceof Float32Array ? 'f32' : array instanceof Uint32Array ? 'u32' : 'i32';
}

function shaderCode(wgsl: string, genes: string, data: [string, GpuArray][]): string {
    //The given code comes first, so that the line numbers in errors are right
    return `${wgsl}
@group(0) @binding(0) var<storage, read_write> microverse_scores: array<f32>;
//Chromosome i has the genes from offsets[i] to offsets[i + 1]
@group(0) @binding(1) var<storage, read> microverse_offsets: array<u32>;
@group(0) @binding(2) var<storage, read> genes: array<${genes}>;
${data.map(([name, array], i) => `@group(0) @binding(${i + 3}) var<storage, read> ${name}: array<${elementType(array)}>;`).join('\n')}

@compute @workgroup_size(${workgroupSize})
fn microverse_main(@builtin(global_invocation_id) id: vec3u) {
    if (id.x < arrayLength(&microverse_scores)) {
        let start = microverse_offsets[id.x];
        microverse_scores[id.x] = fitness(start, microverse_offsets[id.x + 1] - start);
    }
}`;
}

/** WebGPU only logs a warning when something fails, and leaves the results at 0. This rejects instead. */
async function checked<T>(device: GPUDevice, action: () => T): Promise<T> {
    let result: T;
    let errors: Promise<GPUError | null>[] = [];
    device.pushErrorScope('validation');
    device.pushErrorScope('out-of-memory');
    try {
        result = action();
    } finally {
        errors = [device.popErrorScope(), device.popErrorScope()];
    }
    for (const error of await Promise.all(errors))
        if (error)
            throw new Error(error.message);
    return result;
}

function upload(device: GPUDevice, data: GpuArray): GPUBuffer {
    const buffer = device.createBuffer({ size: data.byteLength, usage: Usage.STORAGE | Usage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data as GpuArray & { buffer: ArrayBuffer });
    return buffer;
}

async function compile(device: GPUDevice, code: string, layout: GPUBindGroupLayout): Promise<GPUComputePipeline> {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code });
    //The messages have the details
    device.popErrorScope().catch(() => {});
    const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
    if (errors.length)
        throw new Error(`Invalid WGSL: ${errors.map(m => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n')}`);
    return device.createComputePipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        compute: { module }
    });
}

/**
 * Creates a `fitnessBatchFn` that scores every chromosome with a WGSL function, in a single dispatch.
 *
 * In browsers get the device from `navigator.gpu`, in node from a package like `webgpu`.
 */
export function gpuFitness<G>(
    device: GPUDevice,
    /** `encode` turns genes that are not numbers into numbers. */
    options: GpuFitnessOptions & { encode: (gene: G) => number }
): GpuFitnessBatchFn<G>;
export function gpuFitness(device: GPUDevice, options: GpuFitnessOptions): GpuFitnessBatchFn<number>;
export function gpuFitness(
    device: GPUDevice,
    { wgsl, genes: geneType = 'f32', data = {}, encode }: GpuFitnessOptions & { encode?: (gene: any) => number }
): GpuFitnessBatchFn<any> {
    const arrays = Object.entries(data);
    for (const [name, array] of arrays)
        if (!array.length)
            throw new Error(`The data must not be empty: ${name}`);

    async function prepare() {
        const { layout, buffers } = await checked(device, () => ({
            //Not inferred from the shader, that leaves out whatever the fitness function doesn't use
            layout: device.createBindGroupLayout({
                entries: Array.from({ length: arrays.length + 3 }, (_, binding) => ({
                    binding,
                    visibility: STAGE_COMPUTE,
                    buffer: { type: binding ? 'read-only-storage' as const : 'storage' as const }
                }))
            }),
            buffers: arrays.map(([, array]) => upload(device, array))
        }));
        return { layout, buffers, pipeline: await compile(device, shaderCode(wgsl, geneType, arrays), layout) };
    }

    let preparation: ReturnType<typeof prepare> | undefined;

    return async function (chromosomes: Chromosome<any>[]) {
        const count = chromosomes.length;
        const { layout, buffers, pipeline } = await (preparation ??= prepare());

        const offsets = new Uint32Array(count + 1);
        chromosomes.forEach((c, i) => { offsets[i + 1] = offsets[i] + c.length; });
        //Buffers can't be empty, even if all of the chromosomes are
        const genes = new arrayTypes[geneType](Math.max(1, offsets[count]));
        chromosomes.forEach((c, i) => genes.set(encode ? c.map(gene => encode(gene)) : c, offsets[i]));

        //Everything but the data belongs to this generation
        const temporary: GPUBuffer[] = [];
        const keep = (buffer: GPUBuffer) => (temporary.push(buffer), buffer);
        try {
            const { result, mapping } = await checked(device, () => {
                const size = count * Float32Array.BYTES_PER_ELEMENT;
                const scores = keep(device.createBuffer({ size, usage: Usage.STORAGE | Usage.COPY_SRC }));
                const result = keep(device.createBuffer({ size, usage: Usage.COPY_DST | Usage.MAP_READ }));
                const inputs = [offsets, genes].map(array => keep(upload(device, array)));

                const encoder = device.createCommandEncoder();
                const pass = encoder.beginComputePass();
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, device.createBindGroup({
                    layout,
                    entries: [scores, ...inputs, ...buffers].map((buffer, binding) => ({ binding, resource: { buffer } }))
                }));
                pass.dispatchWorkgroups(Math.ceil(count / workgroupSize));
                pass.end();
                encoder.copyBufferToBuffer(scores, 0, result, 0, size);
                device.queue.submit([encoder.finish()]);

                const mapping = result.mapAsync(MAP_MODE_READ);
                //When there is another error, that one is the cause
                mapping.catch(() => {});
                return { result, mapping };
            });
            await mapping;
            return new Float32Array(result.getMappedRange().slice(0));
        } finally {
            for (const buffer of temporary)
                buffer.destroy();
        }
    };
}
