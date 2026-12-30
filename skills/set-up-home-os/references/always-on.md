# Start Home OS with the computer

Use full paths. `FOLDER` is the project folder and `NODE` is what `command -v node` prints (`(Get-Command node).Source` on Windows). For another port, add `--port 4650` after `scripts/start.js` in the file or task. Ask before you add anything, and say how to take it away.

If `NODE` has a version number in its path, it comes from a tool such as nvm or fnm. Tell them: when that version is removed, Home OS no longer starts until the path here is changed.

The computer must not sleep. Ask them to switch that off in the power settings. On a laptop, closing the lid usually puts it to sleep.

## Linux

Write `~/.config/systemd/user/home-os.service`:

```
[Unit]
Description=Home OS

[Service]
WorkingDirectory=FOLDER
ExecStart=NODE --disable-warning=ExperimentalWarning scripts/start.js
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
```

```
systemctl --user daemon-reload
systemctl --user enable --now home-os
systemctl --user status home-os
```

It starts when they log in. To start it without a login, `loginctl enable-linger` is needed once. Some systems ask for a password for that, which they type themselves.

- Stop: `systemctl --user stop home-os`. Start again after a change: `systemctl --user restart home-os`.
- Take it away: `systemctl --user disable --now home-os`, then delete the file.
- What went wrong: `journalctl --user -u home-os -n 30`

## Mac

Write `~/Library/LaunchAgents/org.home-os.starter.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>org.home-os.starter</string>
  <key>ProgramArguments</key><array><string>NODE</string><string>--disable-warning=ExperimentalWarning</string><string>scripts/start.js</string></array>
  <key>WorkingDirectory</key><string>FOLDER</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardErrorPath</key><string>/tmp/home-os.log</string>
</dict></plist>
```

```
plutil -lint ~/Library/LaunchAgents/org.home-os.starter.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.home-os.starter.plist
launchctl print gui/$(id -u)/org.home-os.starter | grep state
```

It starts when they log in. Keep the project out of Documents, Desktop and Downloads: macOS stops background programs from reading those.

- Stop and take it away: `launchctl bootout gui/$(id -u)/org.home-os.starter`, then delete the file. To only restart: `launchctl kickstart -k gui/$(id -u)/org.home-os.starter`
- What went wrong: `/tmp/home-os.log`

## Windows

Save as a `.ps1` file with `FOLDER` and `NODE` filled in, and run it with `powershell.exe -NoProfile -ExecutionPolicy Bypass -File thefile.ps1`. `conhost --headless` keeps a black window from staying open.

```powershell
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument '--headless "NODE" --disable-warning=ExperimentalWarning scripts\start.js' -WorkingDirectory 'FOLDER'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0 -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'Home OS' -Action $action -Trigger $trigger -Settings $settings
Start-ScheduledTask -TaskName 'Home OS'
```

It starts when they log in.

- Stop: `npm.cmd run stop` in the project folder. `Stop-ScheduledTask` ends only the task and leaves the app running.
- Start again: `Start-ScheduledTask -TaskName 'Home OS'`. After a change, do both.
- Take it away: `Unregister-ScheduledTask -TaskName 'Home OS'`
