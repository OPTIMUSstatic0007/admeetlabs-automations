/** Saves something to do later. */
export const schedule = ({ biz, kind, runAt, payload, c }) => c.query('insert into jobs (business_id,kind,run_at,payload) values ($1,$2,$3,$4)', [biz.id, kind, runAt, payload])
/** Seconds in the demo, days in real life. */
export const later = (biz, now, { demoSeconds, days = 0, hours = 0 }) => new Date(+now + (biz.settings.demo ? demoSeconds * 1000 : days * 864e5 + hours * 36e5))
