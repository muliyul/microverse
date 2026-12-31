/// <reference lib="dom" />
import {Algorithm, mulberry32, Operators, type FitnessOptions} from '../src';
import {getDevice, jsFitness} from '../benchmark/formula-fitter';
import gpuFitness from '../example/formula-fitter.gpu';
import wasmFitness from '../example/formula-fitter.wasm';
import {targets, type Engine, type Lane, type RaceMessage, type RaceOptions} from './engines';

const nGenes = 8;
const duration = 3000;
const step = 16;

const send = (message: RaceMessage) => postMessage(message);

function evolve(population: number[][], fitness: FitnessOptions<number>) {
    return new Algorithm<number>({
        population,
        //The same for all of them, so they only differ in how far they get
        random: mulberry32(1),
        selector: Operators.Selectors.Truncation(10),
        crossover: Operators.Crossovers.SinglePoint,
        //Mostly small steps, with a large one now and then
        mutator: (dna, random) => {
            dna[Math.floor(random() * nGenes)] += (random() - .5) * 4 * 10 ** (-4 * random());
        },
        ...fitness
    }).generator();
}

async function race({target: name, points, population: size}: RaceOptions, nextFrame: () => Promise<void>) {
    let target = Array.from({length: points}, (_, i): [number, number] => {
        let x = 2 * i / (points - 1) - 1;
        return [x, targets[name](x)];
    });
    let random = mulberry32(1);
    let population = Array.from({length: size}, () => Array.from({length: nGenes}, () => random() * 2 - 1));

    let fitness: [Engine, FitnessOptions<number>][] = [
        ['js', {fitnessFn: jsFitness(target)}],
        ['wasm', {fitnessBatchFn: await wasmFitness(target)}]
    ];
    //Without a GPU the others still race
    let gpu = await getDevice().catch(() => undefined);
    if (gpu)
        fitness.push(['gpu', {fitnessBatchFn: gpuFitness(gpu.device, target)}]);

    let lanes = [];
    for (let [engine, options] of fitness) {
        //Compiling and optimizing is not a part of the race
        let warmup = evolve(population, options);
        let end = performance.now() + 100;
        do await warmup.next(); while (performance.now() < end);
        await warmup.return();
        let state: Lane = {engine, generation: 0, error: NaN, leader: population[0], others: population.slice(0, 40)};
        lanes.push({generations: evolve(population, options), time: 0, state});
    }

    let update = (time: number) => send({
        update: {time, lanes: lanes.map(lane => lane.state), done: time >= duration}
    });
    update(0);
    for (let time = step; time < duration + step; time += step) {
        await nextFrame();
        //One at a time, otherwise they would slow each other down. Each runs until it used the time it was given
        for (let lane of lanes)
            while (lane.time < time) {
                let start = performance.now();
                let {value} = await lane.generations.next();
                lane.time += performance.now() - start;
                let {leader, population: next} = value!;
                lane.state = {
                    engine: lane.state.engine,
                    generation: lane.state.generation + 1,
                    error: -leader._fitness * Math.sqrt(nGenes / points),
                    leader: [...leader],
                    others: next.slice(-40).map(dna => [...dna])
                };
            }
        update(Math.min(time, duration));
    }
}

let resume = () => {};
let started = false;
//The first message has the options. The rest ask for the next frame, so it waits while the page is hidden
onmessage = ({data}: MessageEvent<RaceOptions | 'next'>) => {
    if (data === 'next')
        return resume();
    if (started)
        return;
    started = true;
    race(data, () => new Promise(resolve => { resume = resolve; }))
        .catch(err => send({error: String(err?.message ?? err)}));
};
