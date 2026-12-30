# Home OS starter

A calm household app for one or two adults. It runs on your own computer, and you open it on your phones and on a tablet in the kitchen.

![Home OS with a made-up family, on a kitchen tablet and on a phone: the next event, tonight's dinner, water and the to-do list.](docs/images/look.webp)

By Vatsal Mishra. MIT licence. It is shared as it is.

It shows today at a glance: the next event, tonight's dinner, water and supplements, and what there is to do. Behind that are Meals, Recipes, Shopping and Pantry.

It is made to be changed. Give this folder to a coding agent, tell it about your home, and ask for what you miss. `AGENTS.md` tells the agent how to do that safely.

![Two phones with a made-up family. Between them the request: I'd like a circle on Today for watering the plants. The second phone has it.](docs/images/change.webp)

## Give this to your agent

Paste this into Claude Code, Codex, Antigravity, Cursor or any agent that can run commands on your computer. A normal chat in the browser can't do it.

```
Set up Home OS on this computer for my home.

Get https://github.com/vatsal28/home-os-starter, read skills/set-up-home-os/SKILL.md
in full, and follow it.

I'm not technical. Tell me in one simple line what you're doing at each step. Before you
ask me for any permission, tell me why you need it. Answer my questions as we go. Never
ask me to paste a password or a calendar link into this chat.
```

It installs the app, asks who lives there, connects what you want, and then changes one thing the way you like it. Prefer to do it by hand? Read on.

## Look at it first

You need Node 22.13 or newer from [nodejs.org](https://nodejs.org).

```
npm ci
npm run demo
```

Open http://127.0.0.1:4647. Everything in the demo is made up. It lives in a folder of its own, asks the internet for nothing and never sends a notification.

## Set up your home

```
npm ci
npm start
```

Open http://127.0.0.1:4646. A short page asks for names, colours, your city and food. That is all.

An agent can do the same with one command. `home.example.json` shows everything the file can hold.

```
npm run setup -- home.json
```

The same command changes things later. What the file leaves out stays as it is.

## There is no login

Anyone who can open the address can read and change everything. So:

- Home OS listens on your own computer only (127.0.0.1).
- It refuses to start on an address that the internet can reach.
- It only answers to addresses it knows. You add them in Settings.
- Never put it on the open internet. Do not use port forwarding or Tailscale Funnel.

## Open it on your phone

Use [Tailscale](https://tailscale.com). It makes a private network of your own devices, and it gives the app a secure https address. Notifications and the home screen app need that.

1. Install Tailscale on the computer and on each phone, and sign in on each.
2. On the computer, run `tailscale serve --bg 4646`. It prints an address like `https://home.example.ts.net`.
3. In Home OS, open Home settings and add that address under "Addresses that may open Home OS".
4. Open the address on the phone and add it to the home screen.

For the tablet in the kitchen, do the same. Then open the menu on Today and choose "Use this device as the kitchen screen".

## Calendars

Home settings, Calendars. Paste the private iCal link of a calendar. That page says where Google, Apple and Outlook keep it.

Home OS only reads. The link is a secret: it is saved on your computer, never shown again and never logged. Do not paste it into a chat with an agent.

A change in your calendar can take a while to appear. Home OS looks every ten minutes, and some calendar services renew the link only every few hours.

## Notifications

Someone can get one message when a supplement isn't ticked by its time. Each phone switches it on for itself, on that person's page.

First add a contact address in Home settings. The services of Google, Apple and Mozilla that carry the message want to know who sends it. The message never names the supplement.

## Your data

Everything is in one folder: `.home-os` in your home folder, or where `HOME_OS_DATA` points. It holds settings, lists, recipes, the log, the notification keys and the backups.

- Home OS makes one backup a day and keeps 14. They are in `backups` inside that folder.
- `npm run backup` makes a copy now, with the time in its name. The last 14 of those are kept too.
- `npm run restore` shows the copies. `npm run restore -- 2026-12-03` puts one back. Stop Home OS first.
- `npm run restore -- before` undoes the last restore.

The backups are on the same disk. Copy the folder to another place too, in case the disk breaks.

## What leaves your computer

- The weather: your position, rounded to about a kilometre, goes to [Open-Meteo](https://open-meteo.com). If that fails, it goes to [MET Norway](https://api.met.no) with your contact address, but only if you gave one.
- The city search in the settings goes to Open-Meteo.
- Your calendar links are read from the service they belong to.
- Notifications go through Google, Apple, Mozilla or Microsoft, depending on the phone. The text is encrypted.

Nothing else. There are no accounts, no statistics and no fonts or scripts from other websites. A coding agent sends what it reads to its own company, so don't let it read your data folder without a reason.

## What it can't do

These need a personal agent such as OpenClaw that runs all the time. `docs/api.md` is the way in for one.

- Adding milk to the list by sending a message
- Filling the pantry from a photo of a receipt
- Turning a video into a recipe
- A daily briefing

It also has these limits:

- One or two adults. No children's accounts.
- The words are English. Temperatures are in Celsius, the clock has 24 hours and the week starts on Monday.
- Pollen is only forecast in Europe.
- The food choices change what is suggested. They are not an allergy check.
- It keeps a log of supplements. It gives no medical advice.

## Start it with the computer

Ask your agent, or use what your system has: a systemd user service on Linux, a launchd agent on a Mac, Task Scheduler on Windows. The command is `npm start` in this folder.

| Variable | What it does | Without it |
| --- | --- | --- |
| `HOME_OS_DATA` | The data folder | `.home-os` in your home folder |
| `HOME_OS_PORT` | The port. `npm start -- --port 4650` does the same. | 4646 |
| `HOME_OS_DEMO_PORT` | The port of the demo. `npm run demo -- --port 4657` does the same. | 4647 |
| `HOME_OS_HOST` | The address it listens on, for a home network address | 127.0.0.1 |

## Tests

`npm test` runs the unit tests. The browser tests need `playwright-core` and a Chromium, which are not part of the app. `AGENTS.md` says how.

## Licences

The code is MIT, see `LICENSE`. Fonts, icons, photos and the calendar library have their own licences, see `THIRD_PARTY.md`.
