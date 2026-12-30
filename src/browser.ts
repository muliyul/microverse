//The entry of the browser bundle, `index.ts` is CommonJS and doesn't have named exports once bundled
import { Algorithm } from './algorithm';
import { Operators } from './operators';
import { mulberry32 } from './random';

export { Algorithm, Operators, mulberry32 };
export default { Algorithm, Operators, mulberry32 };
