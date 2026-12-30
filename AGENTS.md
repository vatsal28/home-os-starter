# For the agent that changes this app

A household uses this every day. Keep it calm, keep it working, keep it private.

**Not set up on this computer yet?** Follow `skills/set-up-home-os/SKILL.md` first. This file is for changing the app after that.

## First

1. Read `README.md` for what it is, and this file to the end.
2. Run `npm ci`, then `npm test`. All tests must pass before you change anything.
3. Look at `npm run demo` (http://127.0.0.1:4647). Try every change there first, never on the family's own data.

## Where things are

- **The home's data** is not in this folder. It is in `.home-os` in the user's home folder, or in `HOME_OS_DATA`. Its `settings.json` has the names, the city, food, tiles and calendars.
- **Settings** are read and checked in one place, `server/settings.js`. Everything else asks `public/household.js`: `Household.people`, `Household.name('a')`, `Household.tz`, `Household.tiles`.
- **The server** is `server/app.js`: one list of addresses at the top, small files behind it.
- **The page** is `public/index.html`. `public/app.js` holds the lists and how they are saved.

| To change | Look in |
| --- | --- |
| Today: circles, dinner, header, menu | `public/board.js`, how it looks in `public/tiles.js`, `public/css/today.css` |
| The next event, the calendar sheet | `public/calendar.js`, rules in `public/calendarMonth.js` and `public/boardRules.js` |
| To-dos | `public/todo.js`, rules in `public/todoRules.js`, saving in `server/chores.js` |
| Meals of the week | `public/meals.js`, rules in `public/mealPlan.js` |
| Recipes | `public/recipePage.js`, `public/recipeEdit.js`, saving in `server/recipes.js` |
| Shopping and pantry | `public/app.js`, how it looks in `public/rooms.js`, saving in `server/lists.js` |
| Water, supplements, walks, habits | `public/person.js`, saving in `server/routineState.js` |
| Setup and settings pages | `public/settings.js` |
| Colours | `public/css/theme.css`. The colours people can pick are in `public/household.js`. |
| Tablet and kitchen screen | `public/css/wide.css`, `public/css/week.css`, `public/quiet.js` |
| The sky on the weather card, the recipe form | `public/css/starter.css` |
| Reading calendars | `server/calendar` |

The styles are loaded in the order of `index.html`, and later files adjust earlier ones. Search for a class in all of them before you change it.

## Rules

1. **No names in the code.** People are `a` and `b`. Their names, colours and city come from the settings. The app must also make sense for one adult: no "together", no question whose something is.
2. **Days are days at home.** Never use the clock of the phone or the server for a date. Use `BoardRules.homeDay`, `homeParts` and `homeMidnight`, or `Household.day` for words. Never add 24 hours to get tomorrow, use `addDays`.
3. **Say what changed, not what everything is.** A page sends one small change (`/api/household`, `/api/chores`), and the server applies it to what is saved now. Never add an address that replaces a whole list: two phones would erase each other's changes. Keep `rev`, `expect` and `ifVersion`.
4. **Undo, not "are you sure".** A tap saves at once and offers Undo. Only a deleted recipe asks first.
5. **Never guess.** A calendar that can't be read is named. A failed load never looks like an empty list or a free day. An entry that nobody made is "not logged", never "skipped".
6. **The kitchen screen never shows a supplement's name or a private habit.** The server decides that in `routineState.js`, not the page.
7. **Text from people goes through `esc()` or `escapeHtml()`** before it is put into HTML. Names and event titles too.
8. **Every button is at least 44 by 44 pixels, and text has a contrast of 4.5 to 1**, by day and by night, on a phone 320 pixels wide and on a monitor.
9. **Few words.** Plain and short, no long dashes. Silence means that all is well.
10. **Nothing from other websites.** No fonts, scripts, pictures or statistics from elsewhere. The page's security policy blocks them.
11. **It runs on Linux, macOS and Windows.** No shell commands, no fixed paths, `path.join` instead of slashes.

## Do not touch without asking the person

- Their data folder, by hand. Use the app, `docs/api.md` or `npm run setup`. Make a copy first with `npm run backup`.
- `server/security.js` and `server/addresses.js`. The app has no login. These files are what keeps strangers out. Never make it listen on all addresses, never open it to the internet, never add an exception for a calendar address inside the home network.
- Calendar links. They are secrets. The person pastes them into the settings page. Do not ask for them, print them or log them.
- `push.json`. A new key switches off the notifications on every phone.

## After a change

1. `npm test`. Add a test for what you changed. The tests in `tests` need no network and no browser.
2. Look at it in the demo, at 390 and 1024 pixels wide, light and dark.
3. Restart Home OS with `npm run stop`. A service on Linux or a Mac brings it back by itself with the change. Otherwise start it again. Open pages offer the update by themselves, and the kitchen screen takes it when it is quiet. You never have to raise a version number.

New files in `public` are kept for offline use by themselves. Add a new script to `index.html`, and load rules that both the page and the server use the way `public/habitRules.js` does.

A new setting goes into `check()` in `server/settings.js` with a default, into `shared()` if pages need it, into the defaults of `public/household.js`, onto `public/settings.js` and into `home.example.json`. A test in `tests/settings.test.js` lists every default and needs the new one. That it fails first is right.

Something that belongs to the home and not to one person, such as a daily tick that either of them can make, is saved in `server/lists.js` as a small change with its own name. If it can still be open today, the line "All done for today" in `public/tiles.js` must wait for it.

If a change makes older data unreadable, write the step that brings it over, and test it with old data. The version of a file is `schema` in the routine settings and `user_version` in `recipes.sqlite`.

## Browser tests

They need `playwright-core` and a Chromium or Chrome, which are not part of the app. Install playwright-core outside this folder, then:

```
NODE_PATH=/path/to/node_modules QA_CHROMIUM=/path/to/chrome node qa/run.js
node qa/run.js today          one suite
ONLY="Undo" node qa/run.js    the checks with that word in their name
```

All of them together take more than ten minutes, so run the ones you touched first. They start their own app with a made-up family on port 5311 and stop it at the end. `QA_PORT` changes the port. `node qa/clean-machine.js` copies the app into an empty folder with an empty home and tries everything from setup to restart.

## Reading more

`docs/api.md` describes the addresses for an agent that adds things from outside, such as a chat message that says "add milk".
