# Freeium (desktop)

Windows app. Run `Freeium.exe` (it asks for admin via UAC; tweaks write to HKLM, services and tasks).

## What is real now
- General tweaks: every toggle writes/removes its registry values (and services, tasks, powercfg). Originals are backed up in `%APPDATA%/Freeium/freeium-state.json` and restored when you switch the tweak off. If Windows refuses (policy/Tamper Protection) the toggle reverts and shows the error.
- Fixes, Restore points (create/list/restore/delete), Resources, Services, Debloat (scans installed programs/Appx), Game Profiles (scans Steam/Epic/installed games; applies GPU preference, fullscreen-optimizations, CPU priority, Game Mode), Networking (real adapters, DNS benchmark, Cloudflare speed test, 15 tweaks).
- Apps: installs/uninstalls/upgrades through WinGet in PowerShell.
- Home: live CPU/RAM/disk; temps via PawnIO + LibreHardwareMonitor (downloaded on first install).

## Limits
Game Profiles don't edit in-game graphics settings. Debloat removal can't be undone. Defender toggle needs Tamper Protection off.

## Build
`npm install` then `npm start`, or `npm run dist` on Windows for the installer.

## Live updates (no re-downloading zips)
The interface (`app/freeium.html`) can update itself. Bump the version in `<meta name="freeium-ui">`, then:
1. `node tools/make-update.js https://YOUR-HOST/freeium "What changed" "Another note"`
2. Upload `update-out/freeium.html` and `update-out/latest.json` to that address (GitHub Pages / a release / any https host).
3. Put `"manifest": "https://YOUR-HOST/freeium/latest.json"` in `app/update.json` once, before building.
Installed apps check on start and every 30 minutes, download the new page, and show "Update ready - Restart now".
Changes to the native layer (`native/`, `main.js`) still need a new build; set `minApp` in the manifest for those.

## Installer and GitHub auto-update
1. Create a GitHub repo and push this folder to it.
2. Put `"repo": "yourname/yourrepo"` in `app/update.json` (replace `OWNER/REPO`) and commit.
3. Release: `git tag v1.3.6 && git push --tags`. The workflow in `.github/workflows/release.yml` builds `Freeium-Setup-<version>.exe` on a Windows runner and attaches it, plus `update.json` and `freeium.html`, to a GitHub Release.
4. Installed apps read `releases/latest/download/update.json` on start, download the new interface and offer "Restart now". Changes to `native/` or `main.js` need people to run the new installer (the Release has it).
The installer is one click: it installs for the current user (no folder prompts), adds a Desktop and Start menu shortcut, and launches Freeium. Uninstall from Windows Settings.
