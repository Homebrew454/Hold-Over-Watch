# Holdover Watch

A personal overtime and comp time tracker that installs like an app on Android, iPhone, iPad, Windows and Mac, and works without a connection.

## Install it

Open the app's web address, then:

- **Android (Chrome):** tap **Install app** on the page, or the three-dot menu and **Add to Home screen**.
- **iPhone or iPad (Safari):** tap **Share**, then **Add to Home Screen**. Do this before adding entries.
- **Computer (Chrome or Edge):** click **Install app** on the page, or the install icon in the address bar.

## First-time setup

Under **Pay settings**, add your base hourly wage. Then enter the first day of a pay period and its payday from a pay stub, and your overtime cutoff date if you have one.

## Your data

Everything you enter is stored only on the device you enter it on. There is no account and no server, and this repository contains no one's pay information.

- Devices do not sync with each other.
- Clearing the browser's site data, or losing the device, erases your entries. Use the **Backup** tab regularly.
- To move to another device, save a backup file on the first one and load it on the second. The file contains your wages and entries, so keep it private.

## How pay is figured

- Overtime pay = hours × the wage in effect on the date worked × 1.5 (the multiplier can be changed on any entry).
- Comp time banks hours × the multiplier. Any balance left is treated as paid out on the last check of the year, and does not roll over.
- Tap **Show the math** on the main screen to check every figure against a pay stub. Estimates are not payroll records.

## Changing the app

There is no build step. Edit the files, then change `VERSION` in `sw.js` so installed copies pick up the update.
