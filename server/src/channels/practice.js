import { bus } from '../bus.js'
/** The practice chat: the message is already saved, so sending means showing it on the open page. */
export const practice = { async send (contact, reply, message) { bus.emit(`chat:${contact.business_id}:${contact.address}`, { id: message.id, from: 'clinic', to: contact.address, ...reply }) } }
