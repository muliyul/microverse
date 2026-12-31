export {default as StringOptimizer} from './string-optimizer.ga';
export {default as FormulaFitter, score as formulaScore} from './formula-fitter.ga';
export {default as gpuFormulaFitness} from './formula-fitter.gpu';
export {default as wasmFormulaFitness} from './formula-fitter.wasm';
export {default as GeneticProgramming, evaluate, toFormula} from './genetic-programming.ga';
export {default as TravellingSalesman, score as routeScore} from './travelling-salesman.ga';
export {default as gpuRouteFitness} from './travelling-salesman.gpu';
