//A separate entry (`microverse/workers`), so that only those who use it load it
import { cores, startThread, type Thread } from './threads';
import type { Chromosome } from './types';

export interface WorkerFitnessOptions {
    /** How many workers to start, one less than the number of cores by default. */
    workers?: number;
    /** Passed to the fitness function as its second argument. It is copied to each worker once, when they start. */
    data?: unknown;
}

/** A `fitnessBatchFn` for the options of the algorithm. */
export interface WorkerFitnessBatchFn<G = any> {
    (chromosomes: Chromosome<G>[]): Promise<number[]>;
    /** Stops the workers, and fails whatever they were scoring. They start again if there is more to score. */
    terminate(): void;
}

interface Job {
    resolve(scores: number[]): void;
    reject(err: unknown): void;
}

//The first message has the module and the data, the others have chromosomes to score
const workerCode = `
    let load;
    async function prepare({ url, data }) {
        const module = await import(url);
        //TypeScript compiles default exports to CommonJS in a way that nests them
        const fitness = [module.default, module.default?.default].find(f => typeof f === 'function');
        if (!fitness)
            throw new Error('The default export must be a fitness function: ' + url);
        return chromosome => fitness(chromosome, data);
    }
    //Numbers are slower to read from the arrays that messages create than from arrays that were filled here
    function copy(genes) {
        const result = [];
        for (let i = 0; i < genes.length; i++)
            result.push(genes[i]);
        return result;
    }
    receive(async message => {
        if (!load) {
            load = prepare(message);
            //Reported when there is something to score
            load.catch(() => {});
            return;
        }
        const { id, chromosomes } = message;
        try {
            const fitness = await load;
            send({ id, scores: await Promise.all(chromosomes.map(async c => fitness(copy(c)))) });
        } catch (err) {
            try {
                send({ id, failed: true, err });
            } catch {
                //Not everything that is thrown can be sent
                send({ id, failed: true, err: new Error(String(err)) });
            }
        }
    });`;

class Pool {
    private readonly _workers: { thread: Thread, jobs: Map<number, Job> }[];
    private _nextId = 0;

    constructor(size: number, setup: { url: string, data: unknown }, onStop: (pool: Pool) => void) {
        this._workers = [];
        const fail = (err: Error) => {
            onStop(this);
            this.stop(err);
        };
        try {
            for (let i = 0; i < size; i++) {
                const jobs = new Map<number, Job>();
                const thread = startThread(workerCode, ({ id, failed, err, scores }) => {
                    const job = jobs.get(id);
                    jobs.delete(id);
                    if (!jobs.size)
                        thread.setBusy(false);
                    failed ? job?.reject(err) : job?.resolve(scores);
                }, fail);
                this._workers.push({ thread, jobs });
                thread.send(setup);
            }
        } catch (err) {
            //The data can't be copied
            this.stop(err);
            throw err;
        }
    }

    async score(chromosomes: Chromosome[]): Promise<number[]> {
        const size = Math.ceil(chromosomes.length / this._workers.length);
        const chunks = await Promise.all(this._workers.map(async (_, i) => {
            const chunk = chromosomes.slice(i * size, (i + 1) * size);
            return chunk.length ? this._send(i, chunk) : [];
        }));
        return chunks.flat();
    }

    stop(err: unknown): void {
        for (const { thread, jobs } of this._workers) {
            jobs.forEach(job => job.reject(err));
            jobs.clear();
            thread.stop();
        }
    }

    private _send(worker: number, chromosomes: Chromosome[]): Promise<number[]> {
        const { thread, jobs } = this._workers[worker];
        const id = this._nextId++;
        thread.send({ id, chromosomes });
        thread.setBusy(true);
        return new Promise((resolve, reject) => { jobs.set(id, { resolve, reject }); });
    }
}

/**
 * Creates a `fitnessBatchFn` that scores the chromosomes in several threads.
 *
 * @param url of a module with the fitness function as its default export, like `new URL('./fitness.js', import.meta.url)`.
 * The function gets a chromosome and the `data`, and returns the fitness or a promise for it.
 */
export function workerFitness<G = any>(
    url: URL,
    { workers = Math.max(1, cores - 1), data }: WorkerFitnessOptions = {}
): WorkerFitnessBatchFn<G> {
    if (!Number.isInteger(workers) || workers < 1)
        throw new Error('The number of workers must be a positive integer');
    let pool: Pool | undefined;

    const score = async (chromosomes: Chromosome<G>[]) => {
        if (!pool) {
            //A worker that stopped can't be used again, the next call starts new ones
            pool = new Pool(workers, { url: url.href, data }, stopped => {
                if (pool === stopped)
                    pool = undefined;
            });
        }
        return pool.score(chromosomes);
    };
    return Object.assign(score, {
        terminate() {
            pool?.stop(new Error('The fitness workers were terminated'));
            pool = undefined;
        }
    });
}
