# Sync and share

[All pages](README.md)

Everything here goes directly from device to device over Wi-Fi, with no account or server. It needs the plugin [LAN Link](https://github.com/kl012007/obsidian-lan-link) 1.0.0 or newer. Install both plugins on both devices, open **Devices** in Modpack Tracker and tap **Connect**.

With LAN Link 1.1.0 or newer, a device that you connect like this is only for Modpack Tracker, and other plugins can't use it. If you connect in LAN Link instead, turn on Modpack Tracker there, on both devices.

| You want to | Use |
| --- | --- |
| Give someone a pack once | [Send a pack](#send-a-pack) |
| Give someone a pack, and later its updates | [Following releases](#following-releases) |
| Have all your packs on your phone and computer | [Sync all packs](#sync-all-packs) |

## Send a pack

Open the pack, tap the paper plane, then **Send**. The other device is asked first. If it already has the pack, it can update its own or keep both.

This is a plain copy, and nothing else is shared afterwards.

## Sync all packs

1. Open **Devices** and tap **Sync all packs**.
2. Tap **Allow** on the other device.

From then on, both have the same packs whenever they are connected. Both need Modpack Tracker 1.2.0 or newer.

- If you change different mods or details on both devices, both changes stay. If you change the same thing, the later one wins, going by the clocks of the devices. A config that loses goes to the trash.
- A pack, config or version that is deleted on one device goes to the trash on the other. If the other device changed it in the meantime, it comes back instead.
- If the connection drops, it goes on where it was once both are connected again.
- Deletions are only noticed while Obsidian is open. A note that disappears in any other way comes back.
- **Stop syncing** deletes nothing.
- A device that syncs can change all your packs, so only allow your own.

### Automatic or manual

Under each device that you sync with, choose how its changes arrive:

- **Automatic** makes them right away. This is how it starts.
- **Manual** lets them wait until you accept them.

![Manual sync](manual.png)

With manual, the button on top says **Look at changes** when something waits. For each pack you see what would change:

- **Accept** takes it over. If you changed the pack too, both changes are put together.
- **Keep mine** leaves your pack as it is, and the other device keeps its own. You are asked again when the pack changes on either side. **Look again** in **Devices** brings it back sooner.

Good to know:

- The choice only counts for the device that you make it on. For manual in both directions, choose it on both.
- What waits is remembered by asking the other device again, so you can only look at it while both are connected.
- Going back to **Automatic** also makes the changes that you kept out. You are asked first.

## Following releases

For a pack that you keep working on, others can get each release instead of asking you for a new copy.

**On your device:** [turn on releases](versions.md#releases) and publish one. Tap the paper plane, turn on **Offer new releases later**, and send. This sends the newest release, not what you changed since.

**On the other device:** the pack arrives with its own release page. When you publish a new release, it shows that it's out as soon as both are connected. Nothing changes there until someone taps **Update**.

An update keeps what was changed on that device. If the release changes the same mod or config, the release wins, and the config that was there goes to the trash. If the other device published a release of its own with the same number, yours replaces it.

**Stop it** in the release settings, on either side. You see there which devices can get your releases.

LAN Link renews its keys about once a year. After that, allow the sync again, or send the pack again to keep following it.
