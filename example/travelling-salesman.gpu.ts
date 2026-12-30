/// <reference lib="dom" />
import {gpuFitness} from '../src/webgpu';
import {distances, type City} from './travelling-salesman.ga';

/** The fitness of the travelling salesman, for a whole population at once. */
export default function (device: GPUDevice, cities: City[]) {
    return gpuFitness(device, {
        genes: 'u32',
        data: {distances: distances(cities), nCities: Uint32Array.of(cities.length)},
        wgsl: `
            fn fitness(start: u32, length: u32) -> f32 {
                var sum = 0f;
                for (var i = 0u; i < length; i++) {
                    let a = genes[start + i];
                    let b = genes[start + (i + 1) % length];
                    sum += distances[a * nCities[0] + b];
                }
                return -sum;
            }`
    });
}
