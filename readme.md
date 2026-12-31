<a href="https://www.npmjs.com/package/microverse"><img src="https://img.shields.io/npm/v/microverse" alt="npm version"></a>
<a href="https://github.com/muliyul/microverse/actions/workflows/test.yml"><img src="https://github.com/muliyul/microverse/actions/workflows/test.yml/badge.svg?branch=master" alt="Tests"></a>
<p align="center">
  <img src="logo.png" width="85" height="85"/>
</p>

# microverse
microverse is a tiny library for quickly prototyping genetic algorithms, in node and in browsers.

#### Install
`npm i microverse`

Type definitions are included. In CommonJS use `let {Algorithm, Operators} = require('microverse');`

##### Browsers
Bundlers that support the `browser` field of `package.json` pick the browser build by themselves. Without a bundler, import `dist/browser.mjs` from wherever you serve it:

```html
<script type="module">
    import {Algorithm, Operators} from './node_modules/microverse/dist/browser.mjs';
</script>
```

The API is the same as in node. The browser build includes a polyfill of node streams, which makes up most of its size (about 38 KB gzipped). It needs no other polyfills. There is no `process.stdout` to pipe to, so use events or `for await` to follow the progress. Long runs with a heavy `fitnessFn` are better off in a web worker.

##### Breaking Changes (v2.0.0):
* The selector, crossover, mutator and fitnessFn no longer take a `done` callback. Return the result or a promise for it, and throw (or reject) to fail. `random` takes the place of `done` as the second argument: `(chromosome, done, random) => done(null, result)` becomes `(chromosome, random) => result`. Take care with mutators in plain JavaScript: one that still calls `done` without returning anything does not fail, its result is ignored.
* The built-in selectors and crossovers return promises, and the `Callback` type is gone.
* `run(n)` runs exactly `n` generations (used to be `n + 2`), and `run(0)` runs none (used to run indefinitely).
* `run()` rejects on failure even if there is an `error` listener (used to resolve with `true`).
* bluebird is gone: `run()` and `generator()` use native promises, so bluebird methods like `.tap()` are not available on them, and the global `Promise` is no longer replaced. A failed `run()` that nobody handles (with `catch` or an `error` listener) crashes the process, like any unhandled rejection in node.
* The stream ends when the run is over, waits for slow readers, and drops generations nobody reads. Attach readers before the first generation completes.
* Piping to a non-object stream writes lines of JSON.
* `generator()` is an async generator: use `for await`, or `(await gen.next()).value` (used to be `await gen.next().value`).
* Calling `run()` while a previous run is still going rejects (used to corrupt both runs).
* `Algorithm` no longer has undocumented fields such as `_population` and `_best`, use the events and the result of `run()`.
* The initial population is copied, so the arrays you pass in are never modified or scored.
* `leaders` and `solution` are copies that keep the fitness each leader had when it led, so they are not the same objects as the leaders in events. A later `NaN` fitness no longer replaces the best solution.
* An offspring that is one of the parents is copied before it is mutated.
* `Variable` crossover creates offspring of 1 to `2n - 1` genes (used to be `n` to `2n - 1`, padded with `undefined`).
* `SinglePoint` and `DoublePoint` only cut where both parents have genes, so offspring of parents with different lengths take the length of one of them.

##### Breaking Changes (v1.1.0):
* Chromosomes are now instances of `Array`.

##### Usage (TL;DR):

```typescript
    import {Algorithm, mulberry32, Operators, type AlgorithmOptions} from 'microverse';
    
    let {Crossovers, Selectors} = Operators;
    
    //The same seed always gives the same run. Leave the seed out for a different run every time
    let random = mulberry32(42);
    
    //Generate a random population somehow
    let population: number[][] = [];
    for (let i = 0; i < 10; i++) {
        population.push([random(), random(), random()]);
    }
    
    let opts: AlgorithmOptions<number> = {
        population,
        random,
        selector: Selectors.Truncation(2),
        crossover: Crossovers.Uniform,
        //Find the chromosome with the largest sum
        fitnessFn: chromosome => chromosome.reduce((sum, gene) => sum + gene, 0),
        stopCriteria: leader => leader._fitness > 2.5
    };
    let alg = new Algorithm(opts);
    
    //Subscribe to events
    alg.on('evaluation', ({leader, population}) => {});
    alg.on('selection', ({parents}) => {});
    alg.on('crossover', ({parents, offspring}) => {});
    alg.on('generation', ({generation, leader, parents, population}) => {});
    alg.on('end', ({leaders, solution}) => {});
    
    //Pipe the progress (streams 'generation' events as lines of json)
    alg.pipe(process.stdout);
    
    //Run the algorithm for 100 generations or until the criteria has been met.
    //Without a number it runs until the criteria has been met
    let {solution} = await alg.run(100);
    console.log(solution, solution._fitness);
```

Instead of piping, you can iterate over the generations:

```typescript
    let run = alg.run(100);
    for await (let {generation, leader} of alg) {
        console.log(generation, leader._fitness);
        //Breaking out of the loop stops the algorithm, and so does alg.destroy()
        if (leader._fitness > 2) break;
    }
    //Resolves with the best solution so far
    let {solution} = await run;
```

##### Options:
The crossover, selector, mutator, fitnessFn and fitnessBatchFn may return their result directly or as a promise (so they can be `async`). Throwing or rejecting fails the run.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| population | `Array` | required | The initial chromosomes. |
| selector | `function (population, random)` | required | Returns the parents selected from the population, which is sorted from the worst to the best. |
| crossover | `function (parents, random)` | required | Returns the offspring created. |
| fitnessFn | `function (chromosome)` | required, unless there is a `fitnessBatchFn` | Returns the [fitness](#fitness) value for this chromosome. |
| fitnessBatchFn | `function (chromosomes)` | none | Used instead of `fitnessFn`, scores [many chromosomes with one call](#fitness). |
| mutator | `function (chromosome, random)` | none | Returns the mutated chromosome, or nothing to keep the one it was given (which may be modified in place). |
| stopCriteria | `function (leader, population, state)` | `() => false` | A synchronous [stop criteria](#stop-criteria) to evaluate for each generation (truthy or falsely). |
| lazyEval | `Boolean` | `false` | Will evaluate each solution only once. |
| steadyState | `Boolean \| Object` | `false` | Keeps most of the population in each generation, instead of only the parents. See [steady state](#steady-state). |
| elitism | `Number` | `0` | The part of the population that always survives, from `0` (inclusive) to `1` (exclusive). See [elitism](#elitism). |
| random | `function ()` | `mulberry32()` | Returns a number from 0 (inclusive) to 1 (exclusive). See [random](#random). |

###### Fitness
Lowest fitness `-Infinity`, highest fitness `Infinity`. To reverse this effect (in case of Error measurements like RMS) just prepend the negative sign `return -fitness`. A missing or `NaN` fitness counts as the worst.

`fitnessBatchFn` returns an array (or typed array) with the fitness of the chromosomes in the same order. It is called once per generation, with `lazyEval` only for the chromosomes that have no fitness yet. See [scoring on the GPU](#scoring-on-the-gpu).

###### Stop criteria
`population` is the next one, so offspring in it have no fitness yet. `state` describes the run so far, for example `(leader, population, state) => state.runDuration > 5000 || state.fitnessStdDev < .01`:

| Field | Description |
|-------|-------------|
| generation | Starts from 0 in each run. |
| runDuration | Milliseconds since the run started, including the time it waited for readers. |
| fitnessMean, fitnessMedian, fitnessVariance, fitnessStdDev | Of the population the leader was in. Chromosomes with an infinite, missing or `NaN` fitness are left out, and without any others these are `NaN`. |

###### Steady state
With [steady-state](http://www.obitko.com/tutorials/genetic-algorithms/selection.php) selection, `true` replaces the worst chromosomes, as many as there are parents. For more control pass an object, for example `{replace: .2, survivors: Selectors.Roulette}`:

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| replace | `Number` | required | The part of the population to replace with offspring, between `0` and `1` (both exclusive). |
| survivors | `function (count)` | `Selectors.Truncation`, which replaces the worst | Returns the selector that picks who survives. |

* `replace: 0.2` replaces 20%, whatever the number of parents. At least one chromosome is replaced, and at least one survives. Chromosomes kept by `elitism` are never replaced, even if that leaves less to replace.
* For `survivors`, pass one of the `Selectors` without calling it, or a function like `count => (population, random) => [...]`. Nobody survives twice: the selector is called again with the chromosomes that were not picked yet, until there are enough.

###### Elitism
`0.1` keeps the fittest 10%, and anything above `0` keeps at least the leader. Without it the leader is lost when a selector like `Roulette` doesn't pick it. It has no effect on which parents are selected, for that see `Selectors.Truncation(n)` (`Selectors.Elitism` is its deprecated name).

###### Random
It is passed to the selector, crossover and mutator, so use it there instead of `Math.random` to make runs reproducible with `mulberry32(seed)`. Not suitable for cryptography.

#### Scoring in workers
`workerFitness` creates a `fitnessBatchFn` that scores the population in several threads, in node and in browsers. The fitness function has to be the default export of its own file, because threads don't share functions:

```javascript
    //fitness.js, can import whatever it needs
    export default (chromosome, {goal}) => -Math.abs(simulate(chromosome) - goal);
```

```typescript
    import {Algorithm} from 'microverse';
    import {workerFitness} from 'microverse/workers';

    let fitnessBatchFn = workerFitness(new URL('./fitness.js', import.meta.url), {data: {goal: 42}});
    let alg = new Algorithm({
        //...
        fitnessBatchFn
    });
    await alg.run(100);
    fitnessBatchFn.terminate();
```

* url: `URL` (required) - the file of the fitness function, which may be `async`. In CommonJS use `pathToFileURL` of node.
* workers: `Number` (optional, default: one less than the number of cores) - how many threads to use.
* data: `Any` (optional) - the second argument of the fitness function. It is copied to each worker once, later changes to it have no effect.

Genes and data are copied like [`structuredClone`](https://developer.mozilla.org/docs/Web/API/structuredClone) does, so they can't have functions. `terminate()` stops the workers. In node this is optional, idle workers don't keep the process running.

Bundlers don't always process a file that is only referred to by a `URL`. If yours doesn't, make it one that browsers can run as is.

In browsers the workers start from a `blob:` URL. If your page has a [content security policy](https://developer.mozilla.org/docs/Web/HTTP/Guides/CSP), it has to allow them with `worker-src blob:`, and `script-src` has to allow the file of the fitness function. For example: `script-src 'self'; worker-src blob:`.

It pays off when the fitness function takes at least about a microsecond, cheaper ones are faster without it. With 8 workers a whole generation was about 2 times faster when scoring a chromosome took 1 microsecond, 3 to 4 times with 6 microseconds, and 4 to 7 times with 60 (Apple M2 Max, node 24). More workers than fast cores may not help.

#### Scoring on the GPU
`gpuFitness` creates a `fitnessBatchFn` that scores the whole population with WebGPU. You only write the fitness function, in [WGSL](https://www.w3.org/TR/WGSL/):

```typescript
    import {Algorithm} from 'microverse';
    import {gpuFitness} from 'microverse/webgpu';

    let adapter = await navigator.gpu.requestAdapter();
    let device = await adapter.requestDevice();

    let alg = new Algorithm({
        //...
        //Find the chromosome that is the closest to the target
        fitnessBatchFn: gpuFitness(device, {
            data: {goal: new Float32Array([1, 2, 3])},
            wgsl: `
                fn fitness(start: u32, length: u32) -> f32 {
                    var sum = 0f;
                    for (var i = 0u; i < length; i++) {
                        sum += abs(genes[start + i] - goal[i]);
                    }
                    return -sum;
                }`
        })
    });
```

* wgsl: `String` (required) - code with a `fitness` function. The genes of the chromosome are `genes[start]` to `genes[start + length - 1]`, and chromosomes may have different lengths.
* genes: `'f32' | 'u32' | 'i32'` (optional, default: `'f32'`) - the type of `genes` in the shader.
* data: `Object` (optional) - a `Float32Array`, `Uint32Array` or `Int32Array` for everything else the fitness depends on, available in the shader by name. It is uploaded once, later changes to it have no effect.
* encode: `function (gene)` (required if genes are not numbers) - returns a number for the gene, like `letter => letter.charCodeAt(0)`.

WGSL has no reliable `NaN` or `Infinity`. To rule a chromosome out, return a very low number such as `-3.4e38`.

See the [formula fitter](example/formula-fitter.gpu.ts) and the [travelling salesman](example/travelling-salesman.gpu.ts) for complete examples. Node has no WebGPU of its own, but packages such as [webgpu](https://www.npmjs.com/package/webgpu) provide a device. With that one, keep a reference to the result of `create()` for as long as you use the device, otherwise node may crash:

```typescript
    import {create} from 'webgpu';

    //Global, so that it is not garbage collected
    globalThis.gpu = create([]);
    let adapter = await globalThis.gpu.requestAdapter();
    let device = await adapter.requestDevice();
```

It only pays off when there is a lot to score, see the [comparison](#javascript-webassembly-or-the-gpu).

Shaders calculate with 32 bit floats, so the fitness is slightly different than on the CPU, and the same seed may lead to a different run.

#### Scoring with WebAssembly
A `fitnessBatchFn` can also call WebAssembly, which needs no GPU and has 64 bit floats. The [formula fitter](example/formula-fitter.wasm.ts) is a complete example, with its fitness function [written in AssemblyScript](example/assembly/formula-fitter.ts):

```typescript
    let alg = new Algorithm({
        //...
        fitnessBatchFn: await wasmFormulaFitness(target)
    });
```

#### JavaScript, WebAssembly or the GPU
[Watch them fit a formula, and run the benchmark in your browser](https://muliyul.github.io/microverse/).

These are the times to score a population of polynomials with 8 coefficients, and to evolve a whole generation of them (Apple M2 Max, Chrome 159, one CPU thread). The speedups are of whole generations, compared to JavaScript:

| Points | Population | Fitness JS | Fitness WASM | Fitness GPU | Generation JS | Generation WASM | Generation GPU | WASM speedup | GPU speedup |
|-------:|-----------:|-----------:|-------------:|------------:|--------------:|----------------:|---------------:|-------------:|------------:|
| 20 | 100 | 0.01 ms | 0.01 ms | 0.28 ms | 0.06 ms | 0.05 ms | 0.34 ms | 1.2x | 0.18x |
| 20 | 1000 | 0.14 ms | 0.07 ms | 0.34 ms | 0.67 ms | 0.56 ms | 0.93 ms | 1.2x | 0.72x |
| 20 | 10000 | 1.43 ms | 0.68 ms | 0.88 ms | 7.71 ms | 6.52 ms | 7.05 ms | 1.2x | 1.1x |
| 1000 | 100 | 0.63 ms | 0.16 ms | 1.12 ms | 0.65 ms | 0.21 ms | 1.16 ms | 3.1x | 0.56x |
| 1000 | 1000 | 6.29 ms | 1.63 ms | 1.18 ms | 6.67 ms | 2.15 ms | 1.71 ms | 3.1x | 3.9x |
| 1000 | 10000 | 63.51 ms | 16.67 ms | 2.61 ms | 73.37 ms | 22.86 ms | 8.86 ms | 3.2x | 8.3x |
| 10000 | 100 | 6.36 ms | 1.64 ms | 8.44 ms | 6.76 ms | 1.70 ms | 8.51 ms | 4.0x | 0.79x |
| 10000 | 1000 | 64.06 ms | 16.65 ms | 8.67 ms | 65.90 ms | 17.15 ms | 9.60 ms | 3.8x | 6.9x |
| 10000 | 10000 | 637.85 ms | 167.71 ms | 19.00 ms | 659.64 ms | 173.16 ms | 25.25 ms | 3.8x | 26x |

With a lot of points WebAssembly is about 2 times faster than JavaScript, and SIMD, which calculates two points at once, doubles that. It has no round trip to the GPU, so it is the fastest of the three until there is a lot to score.

#### Factories:
```typescript
    import {Operators} from 'microverse';
    
    let {Crossovers, Selectors} = Operators;
    let {SinglePoint, DoublePoint, Uniform, Arithmetic} = Crossovers;
    let {Truncation, Roulette, Rank, Tournament, UniformRandom, StochasticUniversal} = Selectors;
    
    //Returns a selector function that selects 
    //2 parents based on the Roulette Wheel algorithm.
    let rws = Roulette(2);
    
    //Returns a selector function that selects 2 parents,
    //each of them the fittest of 3 random chromosomes (2 by default).
    let tournament = Tournament(2, 3);
    
    //Returns a crossover function that spreads
    //parents traits evenly across a new offspring
    let uxo = Uniform;
```

Note: Read more about [crossovers](http://www.obitko.com/tutorials/genetic-algorithms/crossover-mutation.php) and [selectors](http://www.obitko.com/tutorials/genetic-algorithms/selection.php), including [tournament](https://en.wikipedia.org/wiki/Tournament_selection) and [stochastic universal](https://en.wikipedia.org/wiki/Stochastic_universal_sampling) selection.

## TODO
- [x] Stream / Generator support as population output. 
- [x] Add more crossover functions (Single Point, Double Point, Arithmetic).
- [x] Add more selector functions (Roulette Wheel, Rank, Steady-State).
- [x] Proper object stream output.
- [x] Add [genetic programming example](example/genetic-programming.ga.ts).
- [x] Make it available to browsers.
- [x] Benchmarks.

## Development
Install dependencies: `npm i`

Run tests: `npm test`

Run the same tests in Chromium, against the browser build: `npx playwright install chromium` once, then `npm run test:browser`

Compare scoring in JavaScript, in WebAssembly and on the GPU: `npm run benchmark` (uses the installed Chrome, set `BROWSER_CHANNEL` for another one)

Build the [benchmark page](https://muliyul.github.io/microverse/) and serve it on localhost: `npm run site -- --serve`. It is deployed from `master`

Type check: `npm run typecheck`

Build to `dist`: `npm run build`

Publish to npm: bump the version with `npm version`, merge it to `master`, then run the [Publish to npm](https://github.com/muliyul/microverse/actions/workflows/publish.yml) workflow. It also creates the GitHub release, with the merged pull requests as its notes
