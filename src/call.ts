import type { Callback } from './types';

/** Promise for the result of an operator, which rejects when it reports an error or throws. */
export function call<R>(operator: (done: Callback<R>) => void): Promise<R> {
    return new Promise((resolve, reject) => {
        operator((error, result) => error ? reject(error) : resolve(result as R));
    });
}
