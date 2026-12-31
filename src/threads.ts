import { cpus } from 'os';
import { Worker } from 'worker_threads';

//The browser build uses `threads.browser.ts` instead of this file

export interface Thread {
    send(message: unknown): void;
    /** An idle thread should not keep the process alive. */
    setBusy(busy: boolean): void;
    stop(): void;
}

export const cores = cpus().length;

/** The code can use `send(message)` and `receive(callback)`. */
export function startThread(code: string, onMessage: (message: any) => void, onError: (err: Error) => void): Thread {
    const worker = new Worker(`
        const { parentPort } = require('worker_threads');
        const send = message => parentPort.postMessage(message);
        const receive = callback => parentPort.on('message', callback);
        ${code}`, { eval: true });
    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.on('exit', () => onError(new Error('A fitness worker has stopped')));
    worker.unref();
    return {
        send: message => worker.postMessage(message),
        setBusy: busy => { busy ? worker.ref() : worker.unref(); },
        stop: () => { worker.terminate(); }
    };
}
