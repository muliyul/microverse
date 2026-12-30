/// <reference lib="dom" />
import type {FitnessBatchFn} from '../src';

//Each invocation scores one chromosome against all of the points
const shader = `
@group(0) @binding(0) var<storage, read> points: array<vec2f>;
@group(0) @binding(1) var<storage, read> genes: array<f32>;
//Chromosome i has the genes from offsets[i] to offsets[i + 1]
@group(0) @binding(2) var<storage, read> offsets: array<u32>;
@group(0) @binding(3) var<storage, read_write> sums: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    let chromosome = id.x;
    if (chromosome >= arrayLength(&sums)) {
        return;
    }
    let start = offsets[chromosome];
    let end = offsets[chromosome + 1];
    var sum = 0f;
    for (var p = 0u; p < arrayLength(&points); p++) {
        let point = points[p];
        var y = 0f;
        for (var i = end; i > start; i--) {
            y = y * point.x + genes[i - 1];
        }
        let diff = y - point.y;
        sum += diff * diff;
    }
    sums[chromosome] = sum;
}`;

/**
 * The fitness of the formula fitter, for a whole population at once.
 * Shaders have no 64 bit floats, so expect about 6 correct digits.
 *
 * In browsers get a device from `navigator.gpu`, in node from a package like `webgpu`.
 */
export default function (device: GPUDevice, target: [number, number][]): FitnessBatchFn<number> {
    let upload = (data: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => {
        let buffer = device.createBuffer({size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST});
        device.queue.writeBuffer(buffer, 0, data);
        return buffer;
    };

    let pipeline = device.createComputePipeline({
        layout: 'auto',
        compute: {module: device.createShaderModule({code: shader})}
    });
    //The points never change, so they are only uploaded once
    let points = upload(new Float32Array(target.flat()));

    return async function (chromosomes) {
        let offsets = new Uint32Array(chromosomes.length + 1);
        chromosomes.forEach((c, i) => offsets[i + 1] = offsets[i] + c.length);
        //Buffers can't be empty, even if all of the chromosomes are
        let genes = new Float32Array(Math.max(1, offsets[chromosomes.length]));
        chromosomes.forEach((c, i) => genes.set(c, offsets[i]));

        //Without this a failure only logs a warning and leaves the sums at 0, which is a perfect score
        device.pushErrorScope('validation');
        device.pushErrorScope('out-of-memory');

        let size = chromosomes.length * Float32Array.BYTES_PER_ELEMENT;
        let sums = device.createBuffer({size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC});
        let result = device.createBuffer({size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
        let inputs = [points, upload(genes), upload(offsets)];

        let encoder = device.createCommandEncoder();
        let pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [...inputs, sums].map((buffer, binding) => ({binding, resource: {buffer}}))
        }));
        pass.dispatchWorkgroups(Math.ceil(chromosomes.length / 64));
        pass.end();
        encoder.copyBufferToBuffer(sums, 0, result, 0, size);
        device.queue.submit([encoder.finish()]);

        let errors = [device.popErrorScope(), device.popErrorScope()];
        try {
            let [, ...failures] = await Promise.all([result.mapAsync(GPUMapMode.READ), ...errors]);
            for (let failure of failures)
                if (failure)
                    throw new Error(failure.message);
            return Array.from(new Float32Array(result.getMappedRange()), (sum, i) => {
                return -Math.sqrt(1 / chromosomes[i].length * sum);
            });
        } finally {
            //Everything but the points belongs to this generation
            for (let buffer of [...inputs.slice(1), sums, result])
                buffer.destroy();
        }
    };
}
