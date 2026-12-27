# Packs

[All pages](README.md)

![All packs](library.png)

## The list

Each card shows the name, pack version, platform, Minecraft version, and how many mods and configs there are. It also says how many changes you made since the last saved version, or that a [new release](sync.md#following-releases) is out.

- **Search** finds packs by name, description, platform and version. It also finds the packs that have a certain mod.
- **Filter** by platform or Minecraft version, and **sort** by last change, name, newest Minecraft or most mods.

The landscape is drawn from the pack's name. The more mods it has, the more ores are in the ground.

## Import

| File | What is read |
| --- | --- |
| Modrinth `.mrpack` | Mods, versions, platform, configs |
| CurseForge `.zip` | Mods, platform, configs. Mod versions are missing, because these files only have numbers for them. |
| Prism or MultiMC instance `.zip` | Mods, versions, platform, configs |
| Your `.jar` files | Mods and versions. Check the Minecraft version yourself, as jar files don't say it reliably. |

You choose which configs to keep. With more than 40, none are chosen at first. Files over 300 KB and files that aren't text are left out.

## Update from a file

In the menu of a pack (three dots), **Update from a file** reads a new export of the same pack. You see what is different before anything changes. Your notes, categories and links stay. **Remove mods that aren't in the file** decides what happens to the rest.

This is also how to fill in the versions of a CurseForge pack: choose the jar files from its mods folder.

## Edit, copy and delete

- The **pencil** changes the name, platform, versions, status, look and description. A new name also renames the folder.
- **Status** is Planned, Building, Playing or Archived. This only labels the pack. The [archive for old versions](versions.md#the-archive) is something else.
- **Copy mod list** puts it on the clipboard as text or as a table.
- **Duplicate** makes a second pack with the same mods and configs, but without its versions.
- **Delete** moves the pack's folder to the trash.
