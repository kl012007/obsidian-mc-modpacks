# Modpack Tracker for Obsidian

Your Minecraft modpacks in Obsidian: which platform and version each one uses, its mods, its configs, and what changed between versions. Made for phones as much as for computers.

![All packs](docs/library.png)

- **Every pack** with its Minecraft version, platform (Fabric, Forge, NeoForge, Quilt or Vanilla), pack version and status.
- **Mod lists** with version, side, category, link and notes. Mods can be switched off without losing them.
- **Import** from Modrinth (`.mrpack`), CurseForge (`.zip`), Prism and MultiMC instances, or straight from your `.jar` files. Mods, versions and configs are read from them.
- **Export** as `.mrpack`, to install the pack in the Modrinth app, Prism Launcher and others.
- **Modrinth search** that only shows mods for your version and platform, and also adds the mods that they need.
- **Update check** for all mods from Modrinth, which also shows what isn't available for your Minecraft version.
- **Configs** with colours and search, to copy back after an update.
- **Saved versions** with a list of what changed, and a way back.
- **Releases** for packs that you want them for: a page like on GitHub, with notes, configs and an archive.
- **Sync and share over Wi-Fi** with [LAN Link](https://github.com/kl012007/obsidian-lan-link) 1.0.0 or newer. Every device needs Modpack Tracker 1.2 or newer for this. Changes arrive automatically, or wait until you accept them. No account or server.
- **Your devices and friends apart.** Your own can keep everything in sync. Friends only get the packs that you send, and you choose whether configs and your notes go along.
- **Plain notes.** Mods are a normal table, so everything is readable and can be changed without the plugin.

Each pack gets its own small landscape. The more mods it has, the more ores are in the ground.

![On a phone](docs/phone.png)

## Install

Needs Obsidian 1.8.7 or newer.

**With BRAT (easiest, and works on iPhone):** install the BRAT community plugin, choose **Add beta plugin**, enter `kl012007/obsidian-mc-modpacks`, then turn on **Modpack Tracker** under Settings → Community plugins.

**By hand:** download the files from the [latest release](https://github.com/kl012007/obsidian-mc-modpacks/releases/latest). Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/modpack-tracker/`, restart Obsidian, then turn on **Modpack Tracker** under Settings → Community plugins.

Open it with the box on the left, or the command **Open modpacks**.

![One pack](docs/pack.png)

## Guide

Every feature is explained in the **[guide](docs/README.md)**:

- [Getting started](docs/getting-started.md), with all commands and settings
- [Packs](docs/packs.md), [mods](docs/mods.md) and [configs](docs/configs.md)
- [Versions and releases](docs/versions.md), with the archive
- [Sync and share](docs/sync.md), with your devices and friends, automatic or manual, and following releases
- [Notes and files](docs/files.md), to edit packs by hand
- [When something is wrong](docs/help.md)

## Releases

![The release page](docs/releases.png)

Off until you turn it on for a pack. Each release then has a number, a title, notes, and its own copy of the mods and configs. Old ones can go to an archive, by hand or automatically. A device that you sent the pack to can update to your new releases. [More](docs/versions.md#releases)

## What goes online

Only Modrinth, and only when you search or add mods, check for updates, export a pack, or import one with mods from Modrinth. It then sees your IP address, what you search for, and which mods and Minecraft version you ask about. The pictures in the search come from Modrinth too. **Use Modrinth** in the settings turns all of this off.

## Where the data is

In plain notes in the folder `Modpacks`, which you can change in the settings. [Notes and files](docs/files.md) shows how they look.

## Tested so far

In Obsidian 1.16.2 on Linux, with the phone layout that Obsidian can imitate there:

- Importing and updating from a made-up `.mrpack`, adding mods, configs, saving and going back to versions, renaming, duplicating and deleting.
- Searching, adding and checking for updates with live answers from Modrinth.
- Sending a pack and syncing between two copies of Obsidian on one computer with LAN Link 0.8.0. The address check in LAN Link was changed for this, because the computer had no Wi-Fi address.
- Releases, the archive, following releases, and manual sync, in the same way.
- Those were with version 1.1. The sync of 1.2, which is part of LAN Link now, was tested in the same way for a new pack, changes on both devices while apart, a restart, and updating both from 1.1. Sending, following and manual sync were only tested automatically with it.
- Version 1.4 with LAN Link 1.1.0, in the same way: connecting as your own device and as a friend, moving between the two, sending with and without configs and notes, a friend who may not send, following releases, and updating from 1.1.
- Automatic tests for reading files, versions, changes, releases, Modrinth, and syncing between devices with changes at random and a connection that drops.

**Not tested yet:** installing an exported `.mrpack` in a launcher (looking up its files was tried with live answers, the rest with automatic tests), a real iPhone or Android phone, Windows and macOS, a real Wi-Fi between separate devices, and packs exported by the real Modrinth, CurseForge, Prism and MultiMC apps. Those were only tested with small files in the same format.

## Build

```
npm install
npm test
npm run build
```

## Release

Bump `version` in `manifest.json` (and add it to `versions.json`), then push to `main`. A workflow tests, builds and publishes the release.

## Thanks

Mod data comes from [Modrinth](https://modrinth.com). The interface uses [Preact](https://preactjs.com), and files are read with [fflate](https://github.com/101arrowz/fflate) and [smol-toml](https://github.com/squirrelchat/smol-toml). The icons are [Lucide](https://lucide.dev), as they come with Obsidian.

Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.

## License

[MIT](LICENSE)
