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
3. **Their data is not yours to read.** It is in `.home-os` in their home folder. Use the commands below and don't open those files. What you read goes to the company behind you. You may open Today to check that it works while it holds only their names. Once a calendar or real lists are in it, ask them what they see instead.
4. **Ask before you replace or remove anything.**
5. **Only say something worked after you checked it.** Only they can see their screen, so ask.
6. **Say what it can't do before they find out.** The list is after step 6. If they ask for one of those earlier, say it then.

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
5. "Is there food you don't eat?" The choices are chicken, meat, fish and egg, and any single ingredients by name. It counts for the whole home, so say that if only one of them avoids it.

Tell them with it: "What you type here goes to the company behind me. Your lists and calendars stay on this computer."

## Step 2: Get it

It needs **Node 22.13 or newer**. If it is missing or older, say why, get a yes, and use the current LTS version from [nodejs.org](https://nodejs.org/en/download). Its installer asks for the computer's password: the person types that, not you. With a package manager they already use, use that instead. If another program needs the older version, ask first.

Then, in their home folder:

```
git clone https://github.com/vatsal28/home-os-starter.git
cd home-os-starter
npm ci
npm test
```

**No Git?** Ask to install it, because changes and updates need it: `winget install Git.Git` on Windows, `xcode-select --install` on a Mac (a window from Apple opens), the package manager on Linux.

All tests must pass. If one fails, stop, and say which one.

Offer a look first: `npm run demo` shows a made-up family at http://127.0.0.1:4647. Another port for the demo is `npm run demo -- --port 4657`. Stop it afterwards, and check that the address no longer answers.

## Step 3: Make it theirs

Start it in the background with `npm start`. It says where it runs, usually http://127.0.0.1:4646. If the port is taken, use `npm start -- --port 4650` and that number everywhere below, also in step 4.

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

**Check:** ask them to open the address. "Can you see your names?" Say that this address works only on this computer, and that phones get another one.

## Step 4: Start it with the computer

Follow [references/always-on.md](references/always-on.md) for their system. Say which file or task you add and how to take it away.

**Check it like this.** Ending `npm start` can leave the app itself running, and then everything looks fine while the service fails.

1. Before you start the service: `npm run stop`. It must say "Home OS has stopped".
2. Open `/api/health`. It must **not** answer.
3. Start the service. Now `/api/health` must say `"ready":true`.
4. `npm run stop` once more. It must say that Home OS "was started again by itself". On Windows it stays off instead: start the task again.

## Step 5: Calendars, phones and the kitchen screen

Ask which of these they want now. Each can wait.

- **Calendars.** On this computer they press **Add a calendar** at the top of Today, or open the address with `/settings` at the end. Under "Where do I find the link?" it says where Google, Apple and Outlook keep the private link. They paste it **there**. Home OS only reads calendars. It can take a few hours before a change in the calendar shows.
- **Phones and tablet.** Follow [references/phones-and-tablet.md](references/phones-and-tablet.md).

## Step 6: Make one change together

This is the point of Home OS. Ask: "What is one thing about your home that this should know or show?" If they have no idea, suggest something small, such as a weekly chore, another name for a tab, or a countdown to a birthday.

1. Read `AGENTS.md` in the project. It says where everything is and what not to touch.
2. If a to-do, a habit or a setting already does it, or nearly, say so and offer it first. If they still want their own thing, build it. How it looks can be the point.
3. Make a copy of their data with `npm run backup`. Build the change, add a test, and run `npm test`.
4. Look at it in the demo. Start the demo again after a change in `server`. If you made a new setting that is off at first, switch it on in the demo's settings page.
5. Show them the demo. After a yes, restart Home OS with `npm run stop`. On Linux and a Mac the service brings it back with the change. On Windows, start the task again.
6. Save the change with Git, in this folder only. If Git asks who they are, don't change the computer's settings: `git config user.name "Home OS"` and `git config user.email "home-os@localhost"` in this folder are enough.

## What it can't do

Tell them now, in one short message, before you finish:

- **Needs an agent of their own that is always on, such as [OpenClaw](https://vatsalmishra.org/builds/install-openclaw/):** adding milk by sending a message, filling the pantry from a photo of a receipt, saving a recipe from a video, a morning briefing. `docs/api.md` is the way in for such an agent. Don't pretend to build these here.
- **Not there at all:** children's accounts, writing to calendars, Fahrenheit, a 12-hour clock, languages other than English.
- **Not advice:** the food choices are not an allergy check, and the supplement log is not medical advice.

## Finish

Tell them, in a few lines:

- What works, and what you left for later. Offer to put what is left on their to-do list in Home OS, so that nobody forgets it.
- The address on this computer, and that it works only while the computer is on.
- That they can ask you: "stop Home OS", "start Home OS", or "change my Home OS so that...". Give the commands too, on one line.
- That it makes a backup every day on the same disk. Offer to copy the data folder to another disk now: it is hidden, so they won't find it by themselves.
- That the backup weather service needs a contact address in Home settings. Without one, a bad day of the first service means no weather.

## Later

- **Update:** `npm run backup`, save their own changes with Git, `git pull --no-rebase`, `npm ci`, `npm test`, restart. If their changes and the update clash, explain it before you choose. Never unpack a new copy over the old one: that erases their changes.
- **Something is wrong, or they want to remove it:** [references/answers.md](references/answers.md).

Made by [Vatsal Mishra](https://vatsalmishra.org/builds/). Shared as it is, under the MIT licence.
