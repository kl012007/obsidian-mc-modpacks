# Notes and files

[All pages](README.md)

Everything is kept in plain notes in your vault. You can read and edit them without the plugin, and move packs to any folder.

```
Modpacks/
  Cozy Valley/
    Cozy Valley.md         properties, the table of mods, and anything you write
    Configs/
      sodium-options.json.md
    Versions/
      1.4.0.md             a version or release
```

## A pack

A note is a pack if it has the property `type: modpack`, so you can also make one by hand. The mods are the first table under the heading `## Mods`. Anything else in the note is left alone.

```
---
type: modpack
version: "1.4.0"
minecraft: "1.21.1"
loader: Fabric
loader_version: "0.16.9"
status: Playing
---

## Mods

| Mod | Version | Side | Category | Status | Note |
| --- | --- | --- | --- | --- | --- |
| [Sodium](https://modrinth.com/mod/sodium) | 0.8.15 | Client | Performance | On |  |
```

| Property | Values |
| --- | --- |
| `loader` | Fabric, Forge, NeoForge, Quilt, Vanilla |
| `status` | Planned, Building, Playing, Archived |
| `biome` | Plains, Cherry, Desert, Snow, Ocean, Mushroom, Nether, End |
| `summary` | The description |
| `id` | Set by the plugin, to know the same pack on other devices. Don't change it. |

These are only there if the pack uses releases:

| Property | Meaning |
| --- | --- |
| `releases` | `true` if the pack has a release page |
| `archive_old` | `true` to save and archive old versions automatically |
| `origin`, `origin_id`, `origin_version` | Who the pack comes from, and which of their releases it is on |

## Configs and versions

They belong to the pack in the nearest folder above them.

- `type: modpack-config` has the properties `path`, `mod` and `note`, and the file's text in a code block.
- `type: modpack-version` has `version`, `date`, `minecraft`, `loader` and `loader_version`. Releases can also have `title` and `archived`. The note has the text you wrote, then `## Changes`, `## Mods` and `## Configs`. Releases also have `## Config files` with the full text.

Each release has a copy of all configs, so many releases of a pack with many configs take up more space.

## Outside the vault's notes

Which devices are yours or a friend's, what each friend can do, which ones you sync with, automatic or manual, and who can get your releases is only kept on the device itself. It isn't copied along with the vault.
