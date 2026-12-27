# Admeet Labs automations

WhatsApp-style automations for local businesses in Mumbai, built as demos you can click through. Each one has a practice chat in English, Hindi and Marathi, a staff page, a website and its own n8n canvas. Every business, name, price and message here is made up.

| Business | What it does | Canvas |
|---|---|---|
| [Dentist](businesses/gulmohar) | Books visits, reminds patients, and offers a cancelled time to the waiting list | [picture](n8n/pictures/gulmohar.svg) |
| [Clinic](businesses/parijat) | Gives tokens and tells patients when their turn is near | [picture](n8n/pictures/parijat.svg) |
| [Medical store](businesses/champa) | Tells customers when an order is ready, without ever naming a medicine | [picture](n8n/pictures/champa.svg) |
| [Shop](businesses/kairi) | Takes orders from a web page and offers the same again next month | [picture](n8n/pictures/kairi.svg) |
| [Restaurant](businesses/tamarind) | Books tables by seats, takes direct food orders, asks for a rating | [picture](n8n/pictures/tamarind.svg) |

![The restaurant canvas](n8n/pictures/tamarind.svg)

## Start it
You need [Node.js](https://nodejs.org) 24, and Docker Desktop for the full version.

First time only: `npm install --prefix server`

**Full, with n8n:** open Docker Desktop, wait until it is running, then double-click `start-demo.cmd` (or run `node scripts/setup-env.mjs` and `docker compose up -d --build`). The first start takes a few minutes.

**Light, without Docker or n8n:** double-click `start-light.cmd` and keep the window open. Use one version at a time; both use the same address.

Then open http://127.0.0.1:4500. It links to everything. n8n is at http://127.0.0.1:5678 and asks you to create a login on your own computer the first time.

The staff password is in `.env`, next to `STAFF_PASSWORD`. The file is made on the first start. Never share or commit it.

## How it works
1. A message arrives. The server saves it and calls the business's canvas in n8n.
2. The canvas asks the server for the reply, follows the matching path (booked, cancelled, wants a person and so on) and sends it.
3. Reminders and follow-ups start the canvas when they are due. So do staff buttons.
4. Alerts and a 9 AM summary go to Telegram once you add a bot.

The rules live in the server: free times, seats, prices, consent. Two people cannot book the same time, and nothing is sent to someone who said no. If n8n stops, the server does the work itself.

Changes you make to a canvas inside n8n are kept.

## Check it before a meeting
- `node --env-file=.env scripts/rehearse.mjs` plays all the stories and says PASS or FAIL. It resets the demos and takes about two minutes.
- `npm test --prefix server` runs the tests.

## Change or add a business
Everything about a business is in `businesses/<name>/`:
- `settings.json`: hours, prices, timing, colours, and which parts it uses (`queue`, `orders`, `tables`)
- `texts.json`: its words. Common words are in `businesses/_shared`
- `seed.json`: sample data
- `canvas.json`: the paths on its n8n canvas. Run `node scripts/make-flows.mjs` after a change

Restart with `docker compose up -d --build`.

## Before real use
- A fluent speaker should check the Hindi and Marathi. A dentist or doctor should approve any health advice.
- WhatsApp is not connected. It needs a Meta business account and approved message templates.
- Telegram is built but untested with a real bot. Add your bot token and chat id to `.env`.
- Add backups, separate staff logins and a data protection check.
