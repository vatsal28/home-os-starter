# Questions, trouble and removing it

## Questions people ask

- **What does it cost?** Home OS is free. The agent that sets it up may need a paid plan, and the computer uses electricity.
- **Who can see our data?** It is in a folder on this computer. The weather service gets a rough position, and each calendar is read from its own service. The README has the full list. What they type to you goes to the company behind you: names, city and food. The rest you don't read, which is why you stay out of the data folder.
- **Can it see all my email?** No. It reads only the calendars whose links they paste.
- **What if the computer is off?** Phones show the last lists they saw. Shopping ticks are kept and sent later.
- **Can we use it away from home?** Yes, with Tailscale switched on.
- **Can I open it on my phone?** Yes, on an iPhone or Android, with Tailscale. It is needed at home too: the address on the computer works only there. See phones-and-tablet.md.
- **Is it safe without a login?** On this computer and on their own Tailscale network, yes: everyone there can see and change everything. Not on a network with strangers.
- **Can I move it to another computer?** Yes. Stop it, copy `.home-os` to the home folder there, and set up the app without step 3. Never run two copies on the same data.

## Trouble

| What they see | What to do |
| --- | --- |
| "Port 4646 is already in use" | See what uses it. Don't stop a program you don't know. Use another one: `npm start -- --port 4650`. |
| "Home OS is already running for this data folder" | It runs already, at the address it names. Use that one. |
| "Nothing was changed", with a list | The setup file has a value it doesn't know. The list says which. |
| A phone gets "not allowed" or a blank page | The address isn't on the list. Step 4 for the computer in phones-and-tablet.md. |
| A calendar link is refused | It must be the private iCal link, not the address of the web page. Work and school accounts often switch it off. |
| A calendar is named as unavailable | The service didn't answer. It tries again by itself. If it stays, they make a new link. |
| No weather | It comes back by itself. A network that blocks Open-Meteo leaves it empty. |
| `node:sqlite` is missing | Node is older than 22.13. |
| The page looks old after a change | `npm run stop`, start it again, then accept the update the page offers. |
| "Home OS was started again by itself" | The service or task brings it back. Stop it there. |

After two failed tries at the same problem, stop repeating it. Say what you know, and point them to the [issues page](https://github.com/vatsal28/home-os-starter/issues). Leave out names, links and addresses there.

## Put back a backup

`npm run restore` shows the copies. Stop Home OS, run `npm run restore -- 2026-12-03` with the name of the copy they want, and start it again. Copies made with `npm run backup` have the time in their name. `npm run restore -- before` undoes that.

## Remove it

Ask first whether they want to keep their data.

1. Stop it and take away the start file or task. See always-on.md.
2. `tailscale serve reset` if you set that up and nothing else uses it.
3. Delete the project folder.
4. Delete `.home-os-demo` in the home folder, if they looked at the demo.
5. Only if they said so: delete `.home-os`. It holds everything they typed in, and all backups. Say that this can't be undone.
6. They remove the icon from their phones.
