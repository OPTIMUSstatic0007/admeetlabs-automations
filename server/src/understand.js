// Words people type instead of tapping a button.
export const STOP = /^(stop|unsubscribe|बंद|बंद करो|बंद करा|थांबा|रोकें)[.!]?$/i
export const STOP_WORDS = /^(please |pls |kindly )?(stop|unsubscribe)\b.{0,40}$|\b(stop|don'?t|do not)\b.{0,12}\b(messag|msg|text|contact)|(मैसेज|मेसेज|संदेश).{0,12}बंद/i
export const YES = /^(yes|yes please|yeah|yep|ok|okay|sure|हाँ|हां|जी हाँ|हो|होय)[.!]?$/i
export const NO = /^(no|nope|no thanks|no thank you|नहीं|नाही|नको)[.!]?$/i
export const START = /^start[.!]?$/i
export const HELP = /^(help|person|मदद|मदत)[.!?]?$/i
export const LANGS = [['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']]
export const plain = s => String(s).toLowerCase().replace(/[.,!?।]/g, '').trim()
export const isName = s => /\p{L}{2}|\p{L}\p{M}/u.test(s) && s.length <= 60 && !/[?？]/.test(s) && !YES.test(s) && !NO.test(s)
/** The button on the last message that matches the typed words. */
export async function typed (c, contactId, text) {
  const last = (await c.query(`select body, purpose, booking_id from messages where contact_id=$1 and direction='out' and status='sent' order by id desc limit 1`, [contactId])).rows[0]
  return { last, choice: [...(last?.body.buttons ?? []), ...(last?.body.list ?? [])].find(x => plain(x.title) === plain(text))?.id ?? '' }
}
