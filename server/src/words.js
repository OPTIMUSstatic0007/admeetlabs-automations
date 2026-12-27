import { localDay, showDay, showTime } from './time.js'
export const t = (biz, lang, key, vars = {}) => (biz.texts[lang]?.[key] ?? biz.texts.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? (k === 'biz' ? biz.settings.name : ''))
export const when = (biz, lang, slot) => ({ day: showDay(localDay(slot, biz.settings.tz), lang), time: showTime(slot, lang, biz.settings.tz) })
const btn = (biz, lang, id, key) => ({ id, title: t(biz, lang, key) })
export const button = btn
const about = (biz, lang, b) => ({ name: b.name, ...when(biz, lang, b.slot_at) })
/** Messages the clinic starts. */
export const outgoing = {
  reminder: (biz, l, b) => ({ text: t(biz, l, 'reminder', about(biz, l, b)), buttons: (biz.settings.reminderButtons ?? ['confirm', 'change', 'cancel']).map(k => btn(biz, l, `${k}:${b.id}`, k)) }),
  offer: (biz, l, b, mins) => ({ text: t(biz, l, 'offer', { ...about(biz, l, b), mins }), buttons: [btn(biz, l, `offer_yes:${b.id}`, 'yes'), btn(biz, l, `offer_no:${b.id}`, 'no')] }),
  aftercare: (biz, l, b, key) => ({ text: t(biz, l, 'care.' + key) }),
  feedback: (biz, l, b) => ({ text: t(biz, l, 'feedback', { name: b.name }), [biz.settings.ratings?.length > 3 ? 'list' : 'buttons']: (biz.settings.ratings ?? ['good', 'okay', 'bad']).map(m => btn(biz, l, `fb:${b.id}:${m}`, 'fb.' + m)) }),
  recall: (biz, l, b) => ({ text: t(biz, l, 'recall', { name: b.name }), buttons: [btn(biz, l, 'book', 'book'), btn(biz, l, 'notnow', 'notNow'), btn(biz, l, 'person', 'person')] })
}
