import { EventEmitter } from 'node:events'
/** Live updates to open pages. Topics: chat:<biz>:<address> and staff:<biz>. */
export const bus = new EventEmitter().setMaxListeners(0)
