import { EventEmitter } from "node:events";

/** In-process pub/sub keyed by user id. Enough for one server instance. */
export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(0);
