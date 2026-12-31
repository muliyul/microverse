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

async function race({target: name, points, population: size, order}: RaceOptions, nextFrame: () => Promise<void>) {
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

    let update = (progress: number, running?: Engine) => send({
        update: {progress, running, lanes: lanes.map(lane => lane.state), done: progress === 1}
    });
    let advance = async (lane: typeof lanes[number]) => {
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
    };

    update(0);
    if (order === 'turns')
        for (let time = step; time < duration; time += step) {
            await nextFrame();
            //One at a time, otherwise they would slow each other down. Each runs until it used the time it was given
            for (let lane of lanes)
                while (lane.time < time)
                    await advance(lane);
            update(time / duration);
        }
    else
        for (let [i, lane] of lanes.entries()) {
            let drawn = false;
            let shownAt = 0;
            let frame = nextFrame().then(() => { drawn = true; });
            while (lane.time < duration) {
                await advance(lane);
                //Doesn't stop for each frame, the GPU slows down when it has to wait. A page that is hidden stops it
                if (!drawn && lane.time - shownAt < 250)
                    continue;
                await frame;
                drawn = false;
                shownAt = lane.time;
                update(Math.min((i + lane.time / duration) / lanes.length, .999), lane.state.engine);
                frame = nextFrame().then(() => { drawn = true; });
            }
            await frame;
            if (i < lanes.length - 1)
                update((i + 1) / lanes.length, lanes[i + 1].state.engine);
        }
    if (order === 'turns')
        await nextFrame();
    update(1);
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
