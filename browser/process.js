//The parts of node's `process` that readable-stream needs.
//The usual polyfill implements nextTick with timers, which browsers throttle to 4ms each.
module.exports = {
    env: {},
    nextTick: (callback, ...args) => queueMicrotask(() => callback(...args))
};
