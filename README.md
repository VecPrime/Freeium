<div align="center">

<img src="assets/icon.png" width="84" alt="Freeium">

# Freeium

**Tune, clean and fix Windows. One app, every change reversible.**

[![Latest release](https://img.shields.io/github/v/release/VecPrime/Freeium?style=for-the-badge&color=c4f53c&labelColor=0a0a0c)](https://github.com/VecPrime/Freeium/releases/latest)
[![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-c4f53c?style=for-the-badge&labelColor=0a0a0c)](#install)
[![Free](https://img.shields.io/badge/price-free-c4f53c?style=for-the-badge&labelColor=0a0a0c)](#)

[**Download**](https://github.com/VecPrime/Freeium/releases/latest) &nbsp;·&nbsp; [Features](#features) &nbsp;·&nbsp; [Safety](#safety-first) &nbsp;·&nbsp; [Report a problem](https://github.com/VecPrime/Freeium/issues)

<br>

<img src="docs/home.jpg" width="900" alt="Freeium home screen">

</div>

<br>

## Why Freeium

Most tweak tools give you a long list of switches and no idea what they do. Freeium tells you what each change does, what it costs, and lets you undo it.

- **Every tweak explains itself.** An info popup lists the pros, the cons and an honest impact label: Noticeable, Small, Situational, Privacy, Convenience or Unproven.
- **Everything is reversible.** Original values are saved before a change and put back when you switch it off. One button resets everything Freeium has changed.
- **Nothing is hidden.** Freeium keeps a change log of what it did and when.

<br>

## Features

<table>
<tr>
<td width="50%" valign="top">

### Tweaks
General, Privacy, Power, NVIDIA and Radeon tweaks, plus BIOS and CPU mitigation guidance under Advanced. Search, filter, grid or list view, apply one or apply all.

</td>
<td width="50%" valign="top">

### Auto Tweak
Answer a few questions about how you use your PC and Freeium picks a set of tweaks to suit.

</td>
</tr>
<tr>
<td valign="top">

### Game Profiles
Scans Steam, Epic and installed games, then tunes GPU preference, fullscreen optimizations, CPU priority and in-game graphics settings for supported titles. Capped to your monitor.

</td>
<td valign="top">

### Profiles
Save any set of tweaks as a profile, preview the changes with checkboxes before applying, and share profiles as files.

</td>
</tr>
<tr>
<td valign="top">

### Fixes
18 one-click repairs: Windows Search, system files, Wi-Fi, Bluetooth, Store and updates, Windows Firewall, time sync, game runtimes and more.

</td>
<td valign="top">

### System Restore
Create, list and restore restore points from inside the app, so you can back up before you tweak.

</td>
</tr>
<tr>
<td valign="top">

### Networking
Reads your real adapters, runs a speed test, benchmarks DNS servers and applies network tweaks you can toggle.

</td>
<td valign="top">

### Apps and debloat
Install, update and remove apps through WinGet, and scan for pre-installed apps you do not want.

</td>
</tr>
<tr>
<td valign="top">

### Live monitoring
CPU, GPU and RAM usage plus temperatures from LibreHardwareMonitor, right on Home.

</td>
<td valign="top">

### Best Equipment
Curated picks for CPU, GPU, RAM, SSD, mouse, keyboard and more, with sources and buy links.

</td>
</tr>
</table>

<br>

<div align="center">
<img src="docs/tweaks.jpg" width="48%" alt="Tweaks">
<img src="docs/equipment.jpg" width="48%" alt="Best Equipment">
<br>
<img src="docs/fixes.jpg" width="48%" alt="Fixes">
<img src="docs/search.jpg" width="48%" alt="Search">
</div>

<br>

### Built for speed of use
Press **Ctrl+K** to search every tweak, fix and page. Pin favourites to Home, get a restart banner when a change needs one, and see when each tweak was last changed. Colours, layout (sidebar or top menu), animations and text size are all yours to change.

<br>

## Install

1. Download **Freeium-Setup-x.y.z.exe** from the [latest release](https://github.com/VecPrime/Freeium/releases/latest).
2. Run it. It installs for your user in one click and adds a Desktop and Start menu shortcut.
3. Open Freeium and accept the Windows administrator prompt. Tweaks write to system settings, so they need it.

Freeium updates itself. When a new version is out you get an "Update ready, restart now" prompt.

> **About the Windows warning.** The installer is not code-signed yet, so Windows SmartScreen or your antivirus may warn about it. The source is in this repository and the installer is built by the GitHub workflow you can read in `.github/workflows`. Signing is planned.

<br>

## Safety first

- Make a restore point before you start. Freeium can do it for you from the System Restore page.
- Original values are backed up in `%APPDATA%\Freeium` and restored when you turn a tweak off. If Windows refuses a change (policy or Tamper Protection), the toggle reverts and tells you why.
- The Defender toggle needs Tamper Protection off. Debloat removals cannot be undone.
- **Run the self-check.** In Resources, then Activity, the Self-check tests every script and setting on your PC without changing anything.
- Impact labels, pros and cons are editorial estimates from public sources, not measurements. The before/after benchmark is a rough synthetic test, so differences under about 3% are noise.

Freeium is made by one person and is still young. If something breaks, please [open an issue](https://github.com/VecPrime/Freeium/issues). The Activity tab has a button that prepares a report for you, with your user name removed.

<br>

## Build from source

```bash
npm install
npm start          # run in development (Windows)
npm run dist       # build the installer
```

Releases are built by GitHub Actions when a `v*` tag is pushed. The interface lives in `app/freeium.html`, and the Windows layer is in `native/`.

<details>
<summary>How updates work</summary>

Installed apps check `releases/latest` on start. A new full release is downloaded in the background and offered with "Restart now". The interface can also update on its own without a full reinstall; changes to `native/` or `main.js` need the new installer.

</details>

<br>

<div align="center"><sub>Freeium is not affiliated with Microsoft, NVIDIA, AMD or any game publisher. Trademarks belong to their owners.</sub></div>
