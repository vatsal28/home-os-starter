# Phones and the kitchen screen

Say first what it takes, because most people expect to type in an address: "It needs a free app called Tailscale, on this computer and on every phone, and an account for it. Also at home on your own Wi-Fi. It takes about ten minutes for the first phone."

Home OS has no login, so it must never be on the open internet. [Tailscale](https://tailscale.com) makes a private network of their own devices. It also gives the secure address that the home screen app and notifications need. It has a free plan for personal use: they check what it covers on its [pricing page](https://tailscale.com/pricing).

## The computer

1. They install Tailscale from [tailscale.com/download](https://tailscale.com/download) and sign in. You don't see the login.
2. With their OK, run `tailscale serve --bg 4646`, or the port you chose. The first time it prints a link. They open it and allow secure addresses.
   - On a Mac with the App Store version, the command is `/Applications/Tailscale.app/Contents/MacOS/Tailscale`.
   - On Linux, if it says access is denied, they run it themselves with `sudo`.
3. `tailscale serve status` shows an address like `https://home.example.ts.net`. It must say **tailnet only**. If it says Funnel is on, run `tailscale funnel reset` and look again.
4. Home OS refuses addresses it doesn't know. Add this one with a file and `npm run setup -- file.json`. The list is replaced, so put in every address they use:

```json
{ "network": { "allowed": ["https://home.example.ts.net"] } }
```

## Each phone

1. Install the Tailscale app and sign in to the same network. A partner uses their own login after an invitation from the Tailscale website.
2. Open the address. If it doesn't load, look whether Tailscale is switched on.
3. **iPhone:** in Safari, Share, Add to Home Screen. **Android:** in Chrome, the menu, Add to Home screen or Install app.
4. Open it from the new icon from now on.

**Notifications** are for one thing: a supplement that isn't ticked by its time. They need a contact address in Home settings first. Then each person switches them on, on their own phone, on their own page. On an iPhone this works only from the home screen icon.

## The kitchen screen

Any tablet with a current browser. Do the same as for a phone, then:

1. On Today, open the menu and choose **Use this device as the kitchen screen**. It goes quiet when nobody uses it and hides private things.
2. In the tablet's settings, stop the screen from switching itself off, and keep it on a charger.
3. **iPad:** Settings, Accessibility, Guided Access keeps it in this one app. **Android:** look for app pinning in the security settings.

**Check:** add something to Shopping on a phone. It should be on the tablet the next time that list refreshes.
