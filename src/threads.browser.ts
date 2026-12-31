/// <reference lib="dom" />
import type { Thread } from './threads';

export const cores = navigator.hardwareConcurrency;

export function startThread(code: string, onMessage: (message: any) => void, onError: (err: Error) => void): Thread {
    const url = URL.createObjectURL(new Blob([`
        const send = message => postMessage(message);
        const receive = callback => addEventListener('message', e => callback(e.data));
        ${code}`], { type: 'text/javascript' }));
    const worker = new Worker(url, { type: 'module' });
    worker.onmessage = e => onMessage(e.data);
    worker.onerror = e => onError(new Error(e.message || 'Could not start a fitness worker'));
    return {
        send: message => worker.postMessage(message),
        setBusy: () => {},
        stop: () => {
            worker.terminate();
            URL.revokeObjectURL(url);
        }
    };
}
