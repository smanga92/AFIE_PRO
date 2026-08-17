/**
 * AFIE EventBus
 *
 * Lightweight event emitter used by all engine modules for
 * inter-module communication without tight coupling.
 *
 * Single shared instance for the lifetime of the process.
 */

import { EventEmitter } from 'events';

class AFIEEventBus extends EventEmitter {}

export const EventBus = new AFIEEventBus();
EventBus.setMaxListeners(50);
