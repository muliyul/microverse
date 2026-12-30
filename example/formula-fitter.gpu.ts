/// <reference lib="dom" />
import {gpuFitness} from '../src/webgpu';

/**
 * The fitness of the formula fitter, for a whole population at once.
 * Shaders have no 64 bit floats, so expect about 6 correct digits.
 */
export default function (device: GPUDevice, target: [number, number][]) {
    return gpuFitness(device, {
        //x and y of the first point, x and y of the second, and so on
        data: {points: new Float32Array(target.flat())},
        wgsl: `
            fn fitness(start: u32, length: u32) -> f32 {
                if (length == 0) {
                    return -3.4e38; //There is no -Infinity in WGSL
                }
                var sum = 0f;
                for (var p = 0u; p < arrayLength(&points); p += 2) {
                    var y = 0f;
                    for (var i = start + length; i > start; i--) {
                        y = y * points[p] + genes[i - 1];
                    }
                    let diff = y - points[p + 1];
                    sum += diff * diff;
                }
                return -sqrt(sum / f32(length));
            }`
    });
}
