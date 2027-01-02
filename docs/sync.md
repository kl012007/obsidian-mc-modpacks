# Sync and share

[All pages](README.md)

Everything here goes directly from device to device over Wi-Fi, with no account or server. It needs the plugin [LAN Link](https://github.com/kl012007/obsidian-lan-link) 1.0.0 or newer. Install both plugins on both devices, open **Devices** in Modpack Tracker and connect them there, as [your own or a friend's](#my-devices-and-friends).

With LAN Link 1.1.0 or newer, a device that you connect like this is only for Modpack Tracker, and other plugins can't use it. If you connect in LAN Link instead, turn on Modpack Tracker there, on both devices.

| You want to | Use |
| --- | --- |
| Choose what a device may do | [My devices and friends](#my-devices-and-friends) |
| Give someone a pack once | [Send a pack](#send-a-pack) |
| Give someone a pack, and later its updates | [Following releases](#following-releases) |
| Have all your packs on your phone and computer | [Sync all packs](#sync-all-packs) |

## My devices and friends

**Devices** has two lists, each with its own **Connect** button. Tap the one that fits on both devices, show the code on one and scan it on the other. Each device then asks whose the other one is, and nothing is chosen until you tap it.

| | My devices | Friends |
| --- | --- | --- |
| Sync all packs | Yes, once both turned it on | Never. Requests are turned down |
| See which packs you have | Yes, when syncing | No, only a pack that you send |
| Send you a pack | Yes, you are asked | Yes, you are asked. Can be turned off |
| Configs of a pack you send | Yes | Yes. Can be turned off |
| Your notes on single mods and configs | Yes | No. Can be turned on |
| Archived versions | Yes | Never |
| New releases | If you offered them | If you offered them |

Tap **Access** next to a friend to change what can be changed. It counts from the next time you send something, and for releases that they get later. You also see there which packs they get new releases of, and can stop that.

![What a friend can do](access.png)

Good to know:

- Each device decides this for itself. Your friend chooses on theirs what you may do.
- Descriptions, release notes and the notes of saved versions always go along with a pack.
- **This is a friend's device** and **This is my own device** move a device to the other list. Moving one to friends stops syncing with it, and what it already has stays there.
- A new device counts as a friend's until you choose, and can't sync.
- If a friend turned off sending configs or notes, an update leaves the ones that you have.
- Turning off **Can send me packs** doesn't stop the releases of a pack that you already follow. Stop those in the release settings of the pack.
- This is about modpacks only. In LAN Link itself and in other plugins, all devices are the same. Connect here, and not in LAN Link, to keep a device out of the other plugins that use it.

If you update from 1.3.0 or older, devices that you sync with are in **My devices**, and syncing goes on. You are asked about all others.

## Send a pack

Open the pack, tap the paper plane, then **Send**. The other device is asked first, and below its name you see what stays here if it's a friend's. If it already has the pack, it can update its own or keep both.

This is a plain copy, and nothing else is shared afterwards.

## Sync all packs

This is only for [your own devices](#my-devices-and-friends).

1. Open **Devices** and tap **Sync all packs** next to one of your devices.
2. Tap **Allow** on the other one, where yours has to be in **My devices** too.

From then on, both have the same packs whenever they are connected. Both need Modpack Tracker 1.2.0 or newer.

- If you change different mods or details on both devices, both changes stay. If you change the same thing, the later one wins, going by the clocks of the devices. A config that loses goes to the trash.
- A pack, config or version that is deleted on one device goes to the trash on the other. If the other device changed it in the meantime, it comes back instead.
- If the connection drops, it goes on where it was once both are connected again.
- Deletions are only noticed while Obsidian is open. A note that disappears in any other way comes back.
- **Stop syncing** deletes nothing.
- A device that syncs can change and delete all your packs. That is why friends can't.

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

**Stop it** in the release settings, on either side. You see there which devices can get your releases, and also under **Access** for each friend.

LAN Link renews its keys about once a year. It then counts as a new device: say whose it is and allow the sync again, or send the pack again to keep following it.
