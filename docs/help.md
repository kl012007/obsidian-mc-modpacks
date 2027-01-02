# When something is wrong

[All pages](README.md)

| You see | What to do |
| --- | --- |
| **No device is connected for Modpack Tracker** | Connect it in **Devices**, on both devices: show the code on one and scan it on the other. If they are connected already, **Connect** lets you allow the device. Both have to be in the same Wi-Fi with Obsidian open. |
| **Modpack Tracker isn't running there, or it can't use this device, or something is too old** | Install Modpack Tracker and LAN Link on the other device, turn them on, and update them through BRAT. Then tap **Connect** there and allow this device. |
| **LAN Link is too old** | Update LAN Link on this device to 1.0.0 or newer. |
| **To sync, update Modpack Tracker there** | Update it on the other device through BRAT, and LAN Link too. Versions before 1.2.0 sync in another way, so neither syncing nor sending a pack works with them. Nothing is changed on either device until then. |
| **To sync, update Modpack Tracker on this device** | The other device has a newer version that keeps things this one doesn't know. |
| **Turned down there** | The other device has this one under **Friends**, and friends don't sync. If both are yours, tap **Access** and **This is my own device** there. Then tap **Stop syncing** and **Sync all packs** here to ask again. |
| **Turn it on there too** | On the other device, open **Devices**. If it asks whose this one is, choose **My device**. Then tap **Allow**. |
| **New device** or **Whose is it?** | Say if it's [yours or a friend's](sync.md#my-devices-and-friends). Until then it can't sync. |
| A friend **said no** right away | They may have turned off **Can send me packs** for you. |
| A pack from a friend has no configs or notes | They chose not to send them. |
| **Syncing stopped** | Tap the arrow next to the device to try again, and keep Obsidian open on both. |
| No **Offer new releases later** when sending | The pack needs releases turned on, and one published release that isn't archived. |
| **Not connected** instead of **Update** | The device that the pack came from has to be connected in LAN Link. |
| A pack has no mod versions | It came from a CurseForge file. Choose its jar files with [Update from a file](packs.md#update-from-a-file). |
| **Check updates** finds nothing for a mod | Only mods with a Modrinth link are checked. Tap the mod to add one. |
| Something was deleted by mistake | Look in the trash. Obsidian's setting for deleted files says where that is. |

Still wrong? [Open an issue](https://github.com/kl012007/obsidian-mc-modpacks/issues) with what you did, what happened, and which device you use. A screenshot helps.
