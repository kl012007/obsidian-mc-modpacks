# Modpack Tracker for Obsidian

Your Minecraft modpacks in Obsidian: which platform and version each one uses, its mods, its configs, and what changed between versions. Made for phones as much as for computers.

![All packs](docs/library.png)

- **Every pack** with its Minecraft version, platform (Fabric, Forge, NeoForge, Quilt or Vanilla), pack version and status.
- **Mod lists** with version, side, category, link and notes. Mods can be switched off without losing them.
- **Import** from Modrinth (`.mrpack`), CurseForge (`.zip`), Prism and MultiMC instances, or straight from your `.jar` files. Mods, versions and configs are read from them.
- **Modrinth search** that only shows mods for your version and platform, and also adds the mods that they need.
- **Update check** for all mods from Modrinth, which also shows what isn't available for your Minecraft version.
- **Configs** with colours and search, to copy back after an update.
- **Saved versions** with a list of what changed, and a way back.
- **Sync and share over Wi-Fi** with [LAN Link](https://github.com/kl012007/obsidian-lan-link). No account or server.
- **Plain notes.** Mods are a normal table, so everything is readable and can be changed without the plugin.

Each pack gets its own small landscape. The more mods it has, the more ores are in the ground.

![On a phone](docs/phone.png)

## Install

Needs Obsidian 1.8.7 or newer.

**With BRAT (easiest, and works on iPhone):** install the BRAT community plugin, choose **Add beta plugin**, enter `kl012007/obsidian-mc-modpacks`, then turn on **Modpack Tracker** under Settings → Community plugins.

**By hand:** download the files from the [latest release](https://github.com/kl012007/obsidian-mc-modpacks/releases/latest). Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/modpack-tracker/`, restart Obsidian, then turn on **Modpack Tracker** under Settings → Community plugins.

Open it with the box on the left, or the command **Open modpacks**.

## Mods

![One pack](docs/pack.png)

**Add mods** searches Modrinth, or takes a list that you type or paste. Each line can be a name, a link or the name of a jar file, with a version after it or not.

**Check updates** compares the mods that have a Modrinth link. This plugin only keeps the list, and doesn't touch your game. Update the files in your launcher, then tap the check mark next to a mod, or **Mark all as updated**.

**Update from a file**, in the menu of a pack, reads a new export of the same pack. It shows what is different before anything changes, and keeps your notes and categories.

CurseForge exports only have numbers for the versions of their mods, so those stay empty. The jar files have them: choose these with **Update from a file**, and the versions are filled in for mods with the same name.

## Configs

Each config is a note with the file's text and where it belongs in the game folder. With an import you choose which ones to keep. More than 40 aren't chosen by themselves, as the few that you changed are usually enough. Files over 300 KB and files that aren't text are left out.

## Versions

**Save version** keeps the mod list as it is, with your note and everything that changed since the last one. The pack then shows how many changes came after it. **Go back to this version** brings back its mods, Minecraft version and platform. Configs stay as they are, because a version only notes which of them changed.

## Sync and share

Install [LAN Link](https://github.com/kl012007/obsidian-lan-link) 0.4.0 or newer and Modpack Tracker on both devices, and connect them in LAN Link.

- **One pack:** open it and tap the paper plane. The other device is asked first. If it already has the pack, it can update its own or keep both.
- **All packs:** open **Devices** and tap **Sync all packs**, then **Allow** on the other device. From then on, both have the same packs whenever they are connected.

When syncing:

- If you change different mods or details on both devices, both changes stay. If you change the same thing, the later one wins, going by the clocks of the devices. A config that loses goes to the trash.
- A pack, config or version that is deleted on one device goes to the trash on the other. If the other device changed it in the meantime, it comes back instead.
- Deletions are only noticed while Obsidian is open. A note that disappears in any other way comes back.
- **Stop syncing** deletes nothing.
- A device that syncs can change all packs, so only allow your own. It is recognised by LAN Link's key and by its vault, and has to be allowed again if LAN Link renews that key, about once a year.

## What goes online

Only Modrinth, and only when you search or add mods, check for updates, or import a pack with mods from Modrinth. It then sees your IP address, what you search for, and which mods and Minecraft version you ask about. The pictures in the search come from Modrinth too. **Use Modrinth** in the settings turns all of this off.

## Where the data is

In the folder `Modpacks`, which you can change in the settings. You can move packs anywhere.

```
Modpacks/
  Cozy Valley/
    Cozy Valley.md         properties, the table of mods, and anything you write
    Configs/
      sodium-options.json.md
    Versions/
      1.4.0.md
```

A note is a pack if it has the property `type: modpack`, so you can also make one by hand. The mods are the first table under the heading `## Mods`. Anything else in the note is left alone.

```
---
type: modpack
version: 1.4.0
minecraft: 1.21.1
loader: Fabric
loader_version: 0.16.9
status: Playing
---

## Mods

| Mod | Version | Side | Category | Status | Note |
| --- | --- | --- | --- | --- | --- |
| [Sodium](https://modrinth.com/mod/sodium) | 0.8.15 | Client | Performance | On |  |
```

## Tested so far

In Obsidian 1.16.2 on Linux, with the phone layout that Obsidian can imitate there:

- Importing and updating from a made-up `.mrpack`, adding mods, configs, saving and going back to versions, renaming, duplicating and deleting.
- Searching, adding and checking for updates with live answers from Modrinth.
- Sending a pack and syncing between two copies of Obsidian on one computer with LAN Link 0.8.0. The address check in LAN Link was changed for this, because the computer had no Wi-Fi address.
- Automatic tests for reading files, versions, changes, Modrinth, and syncing between three devices with changes at random and a connection that drops.

**Not tested yet:** a real iPhone or Android phone, Windows and macOS, a real Wi-Fi between separate devices, and packs exported by the real Modrinth, CurseForge, Prism and MultiMC apps. Those were only tested with small files in the same format.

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
