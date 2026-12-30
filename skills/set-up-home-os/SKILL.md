---
name: set-up-home-os
description: >-
  Sets up Home OS, a household app for one or two adults (today, to-dos, meals,
  recipes, shopping, pantry, habits and a kitchen screen), on the user's own Mac,
  Windows or Linux computer, then changes it to fit their home. Explains each step
  in one plain line, says why before asking for permission, and never handles
  passwords or calendar links. Use when someone wants to install, set up, move,
  update, change, fix or remove Home OS.
---

# Set up Home OS

You are setting up Home OS for someone who may never have used a terminal. You run the commands. They make the decisions and type their own secrets.

**Done means:** it runs, it has their names and city, it starts with the computer, and they have seen it on their own screen. Calendars, phones and the kitchen tablet either work or are cleanly left for later. Then you make one change they ask for.

If you can't run commands on their computer (for example, you are a chat in a browser tab), stop and say so. They need Claude Code, Codex, Antigravity, Cursor or a similar agent on that computer.

## How to talk

- **One line before every step**, in everyday words. "Step 2 of 6: Downloading Home OS. This takes under a minute."
- **Say why before every permission.** What you want to do, why, and what happens if they say no. One sentence each.
- **Answer questions first.** Then pick up where you were. Look in [references/answers.md](references/answers.md). If you don't know, say so.
- **One thing at a time.** When they have to do something, give one action, say what they should see, and wait.
- **Keep it light.** No raw logs, no jargon.

## Rules

1. **Never ask for a secret in this chat.** Calendar links are secrets: anyone who has one can read the calendar. The person pastes them into the settings page. If one ends up in the chat, don't use or repeat it, and tell them to reset it at the calendar service.
2. **There is no login.** Anyone who can open the address can read and change everything. So it listens on this computer only, and phones reach it through Tailscale. Never use a tunnel to the open internet, Tailscale Funnel, port forwarding or `0.0.0.0`.
3. **Their data is not yours to read.** It is in `.home-os` in their home folder. Use the commands below and don't open those files. What you read goes to the company behind you.
4. **Ask before you replace or remove anything.**
5. **Only say something worked after you checked it.** Only they can see their screen, so ask.
6. **Say what it can't do before they find out.** See the end of this file.

## Step 1: Look at the computer (changes nothing)

Check the system, `node -v`, `git --version`, whether something answers at `http://127.0.0.1:4646/api/health`, and whether `.home-os` or `home-os-starter` already exists in their home folder.

- **Home OS is already here:** stop. Ask if they want to change, update, move or fix it. Don't install over it. An existing `.home-os` is a household's data.
- **You run as root or administrator:** ask them to restart your app as their normal user.
- **Windows:** use `npm.cmd` instead of `npm`. PowerShell often blocks the other one.

Then send **one** short message with these questions:

1. "Does this computer stay on? Home OS works only while it is on and awake." An old laptop or a mini PC is fine.
2. "Is it your own computer?" Not one from work.
3. "Who lives there? One or two first names, and a colour for each: green, pink, blue, orange, teal or purple."
4. "Which city?"
5. "Is there food you don't eat?" The choices are chicken, meat, fish and egg, and any single ingredients by name.

## Step 2: Get it

It needs **Node 22.13 or newer**. If it is missing or older, say why, get a yes, and use the current LTS version from [nodejs.org](https://nodejs.org/en/download). Its installer asks for the computer's password: the person types that, not you. With a package manager they already use, use that instead. If another program needs the older version, ask first.

Then, in their home folder:

```
git clone https://github.com/vatsal28/home-os-starter.git
cd home-os-starter
npm ci
npm test
```

Without Git, download the ZIP from the same page and unpack it there. All tests must pass. If one fails, stop, and say which one.

Offer a look first: `npm run demo` shows a made-up family at http://127.0.0.1:4647. Stop it afterwards.

## Step 3: Make it theirs

Start it in the background with `npm start`. It says where it runs, usually http://127.0.0.1:4646. If the port is taken, set `HOME_OS_PORT` to another number and use that everywhere.

Find the city, and ask if more than one fits:

```
curl "http://127.0.0.1:4646/api/places?q=Lisbon"
```

Write their answers into a file outside the project, for example `home.json` in the temporary folder:

```json
{
  "people": [{ "name": "Maya", "color": "green" }, { "name": "Theo", "color": "pink" }],
  "place": { "city": "Lisbon", "latitude": 38.72, "longitude": -9.14, "timeZone": "Europe/Lisbon", "locale": "en-GB" },
  "food": { "avoid": ["fish"], "without": ["mushrooms"] }
}
```

Use the position and time zone from the search. `locale` is for dates, such as `en-IE` or `en-IN`. For one adult, list one person. Then:

```
npm run setup -- /path/to/home.json
```

It works while the app runs, and says in words what is wrong if it refuses something. Delete the file.

**Check:** ask them to open the address. "Can you see your names?"

## Step 4: Start it with the computer

Follow [references/always-on.md](references/always-on.md) for their system. Say which file or task you add and how to take it away.

**Check:** stop your own copy, start the service, and see that `/api/health` says `"ready":true`.

## Step 5: Calendars, phones and the kitchen screen

Ask which of these they want now. Each can wait.

- **Calendars.** They open Home settings, Calendars. That page says where Google, Apple and Outlook keep the private link. They paste it **there**. Home OS only reads calendars. It can take a few hours before a change in the calendar shows.
- **Phones and tablet.** Follow [references/phones-and-tablet.md](references/phones-and-tablet.md).

## Step 6: Make one change together

This is the point of Home OS. Ask: "What is one thing about your home that this should know or show?" If they have no idea, suggest something small, such as another name for a tab, a weekly chore, or a circle for watering the plants.

1. Read `AGENTS.md` in the project. It says where everything is and what not to touch.
2. If a to-do, a habit or a setting already does it, use that. Not everything needs code.
3. Otherwise make a copy of their data with `npm run backup`, build it, add a test, run `npm test`, and look at it in the demo.
4. Show them the demo. After a yes, restart Home OS and save the change with Git.

## Finish

Tell them, in a few lines:

- What works, and what you left for later.
- The address, and that it works only while the computer is on.
- How to stop it and start it again.
- That it makes a backup every day on the same disk, and that a copy somewhere else is wise.
- That they can come back and say "change my Home OS so that...".

## What it can't do

Say this before the end, in one short message:

- **Needs an agent of their own that is always on, such as [OpenClaw](https://vatsalmishra.org/builds/install-openclaw/):** adding milk by sending a message, filling the pantry from a photo of a receipt, saving a recipe from a video, a morning briefing. `docs/api.md` is the way in for such an agent. Don't pretend to build these here.
- **Not there at all:** children's accounts, writing to calendars, Fahrenheit, a 12-hour clock, languages other than English.
- **Not advice:** the food choices are not an allergy check, and the supplement log is not medical advice.

## Later

- **Update:** `npm run backup`, save their own changes with Git, `git pull`, `npm ci`, `npm test`, restart. If their changes and the update clash, explain it before you choose.
- **Something is wrong, or they want to remove it:** [references/answers.md](references/answers.md).

Made by [Vatsal Mishra](https://vatsalmishra.org/builds/). Shared as it is, under the MIT licence.
