import { Algorithm as AlgorithmClass } from './algorithm';
import { Operators } from './operators';
import { mulberry32 } from './random';
import type * as types from './types';

const microverse = {
    Algorithm: AlgorithmClass,
    Operators,
    mulberry32
};

//Type-only namespace, so that types can be imported alongside `export =`
namespace microverse {
    export type Algorithm<G = any> = AlgorithmClass<G>;
    export type AlgorithmEvents<G = any> = types.AlgorithmEvents<G>;
    export type AlgorithmOptions<G = any> = types.AlgorithmOptions<G>;
    export type Chromosome<G = any> = types.Chromosome<G>;
    export type Crossover<G = any> = types.Crossover<G>;
    export type CrossoverInfo<G = any> = types.CrossoverInfo<G>;
    export type EvaluatedChromosome<G = any> = types.EvaluatedChromosome<G>;
    export type EvaluationInfo<G = any> = types.EvaluationInfo<G>;
    export type FitnessBatchFn<G = any> = types.FitnessBatchFn<G>;
    export type FitnessFn<G = any> = types.FitnessFn<G>;
    export type FitnessOptions<G = any> = types.FitnessOptions<G>;
    export type FitnessStats = types.FitnessStats;
    export type GenerationInfo<G = any> = types.GenerationInfo<G>;
    export type Mutator<G = any> = types.Mutator<G>;
    export type Random = types.Random;
    export type RunInfo<G = any> = types.RunInfo<G>;
    export type RunState = types.RunState;
    export type SelectionInfo<G = any> = types.SelectionInfo<G>;
    export type Selector<G = any> = types.Selector<G>;
    export type SteadyStateOptions<G = any> = types.SteadyStateOptions<G>;
    export type StopCriteria<G = any> = types.StopCriteria<G>;
}

//Never runs: lets node detect the named exports when imported from an ES module
0 && (module.exports = { Algorithm: microverse, Operators: microverse, mulberry32: microverse });

export = microverse;
