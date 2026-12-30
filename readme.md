<img src="https://travis-ci.org/muliyul/microverse.svg?branch=master">
<p align="center">
  <img src="logo.png" width="85" height="85"/>
</p>

# microverse
microverse is a tiny library for quickly prototyping genetic algorithms. currently only compatible with node.

#### Install
`npm i -S microverse`

##### Breaking Changes (unreleased):
* `run(n)` runs exactly `n` generations (used to be `n + 2`), and `run(0)` runs none (used to run indefinitely).
* `run()` rejects on failure even if there is an `error` listener (used to resolve with `true`).
* The global `Promise` is no longer replaced with bluebird. `run()` still returns a bluebird promise.
* The stream ends when the run is over, waits for slow readers, and drops generations nobody reads. Attach readers before the first generation completes.
* Piping to a non-object stream writes lines of JSON.
* `Variable` crossover creates offspring of 1 to `2n - 1` genes (used to be `n` to `2n - 1`, padded with `undefined`).
* `SinglePoint` and `DoublePoint` only cut where both parents have genes, so offspring of parents with different lengths take the length of one of them.

##### Breaking Changes (v1.1.0):
* Chromosomes are now instances of `Array`.

##### Usage (TL;DR):

```javascript
    let {Algorithm, Operators} = require('microverse');
    let {Crossovers, Selectors} = Operators;
    
    let population = [];
    
    //Generate a random population somehow
    for (let i = 0; i < 5; i++) {
        let chromosome = [...];
        population.push(chromosome);
    }
    
    let opts = {...};
    let alg = new Algorithm(opts);
    
    //Subscribe to events
    alg.on('evaluation', info => {...});
    alg.on('selection', info => {...});
    alg.on('crossover', info => {...});
    alg.on('generation', info => {...});
    alg.on('end', info => {...});
    
    //Run the algorithm indefinitely or until the criteria has met
    alg.run().then(info => {...});
    
    //Run the algorithm for 100 iterations or until the criteria has met
    alg.run(100).then(info => {...});
    
    //Pipe the progress (streams 'generation' events as lines of json)
    alg.pipe(process.stdout); 
    
    //Or iterate over the generations (breaking out of the loop stops the algorithm)
    for await (let info of alg) {...}
    
    //Stop early, the promise resolves with the best solution so far
    alg.destroy();
```

##### Options:
* lazyEval: `Boolean` (optional, default: `false`) - will evaluate each solution only once.
* population: `Array` (required) - an array of chromosomes.
* crossover: `function (parents, done)` (required) - errback accepts the offspring created.
* selector: `function (population, done)` (required) - errback accepts the selected parents from the population created.
* mutator: `function (chromosome, done)` (optional, default: `(chromosome, done) => done()`). errback accepts the mutated chromosome (falsely for unchanged).
* fitnessFn: `function (chromosome, done)` (required) - errback accepts the fitness value for this chromosome. Lowest fitness `-Infinity`, highest fitness `Infinity`. To reverse this effect (in case of Error measurements like RMS) just prepend the negative sign `done(null, -fitness)`
* stopCriteria: `function (leader, population)` (optional, default: `(leader, population) => false`) - A synchronous stop criteria to evaluate for each generation (truthy or falsely).
* steadyState: (optional, default: `false`) - will determine if the algorithm should use the [steady-state](http://www.obitko.com/tutorials/genetic-algorithms/crossover-mutation.php) concept.

##### TypeScript:
Type definitions are included:

```typescript
    import {Algorithm, Operators, type AlgorithmOptions} from 'microverse';
```

#### Factories:
```javascript
    let {Crossovers, Selectors} = require('microverse').Operators;
    let {SinglePoint, DoublePoint, Uniform, Arithmetic} = Crossovers;
    let {Elitism, Roulette, Rank} = Selectors;
    
    //Returns a selector function that selects 
    //2 parents based on the Roulette Wheel algorithm.
    let rws = Roulette(2);
    
    //Returns a crossover function that spreads
    //parents traits evenly across a new offspring
    let uxo = Uniform;
```

Note: Read more about [crossovers](http://www.obitko.com/tutorials/genetic-algorithms/crossover-mutation.php) and [selectors](http://www.obitko.com/tutorials/genetic-algorithms/selection.php). 

## TODO
- [x] Stream / Generator support as population output. 
- [x] Add more crossover functions (Single Point, Double Point, Arithmetic).
- [x] Add more selector functions (Roulette Wheel, Rank, Steady-State).
- [x] Proper object stream output.
- [ ] Add genetic programming example.
- [ ] Make it available to browsers.
- [ ] Benchmarks.

## Development
Install dependencies: `npm i`

Run tests: `npm test`

Type check: `npm run typecheck`

Build to `dist`: `npm run build`
