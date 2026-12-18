#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
label=local.openduet.desktop.update
plist="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat >"$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>$label</string>
<key>ProgramArguments</key><array><string>$(command -v node)</string><string>$PWD/scripts/update-desktop.mjs</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>30</integer>
<key>StandardOutPath</key><string>$HOME/Library/Logs/$label.log</string>
<key>StandardErrorPath</key><string>$HOME/Library/Logs/$label.log</string>
</dict></plist>
PLIST
plutil -lint "$plist"
launchctl bootout "gui/$UID/$label" 2>/dev/null || true
launchctl bootstrap "gui/$UID" "$plist"
