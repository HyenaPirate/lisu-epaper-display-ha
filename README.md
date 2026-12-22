# E-paper Display by Lisu for Home Assistant

Build an 800 × 480 dashboard, select pictures, play audio and control the LEDs on a [Raspberry Pi e-paper display](https://github.com/HyenaPirate/lisu-epaper-display). Home Assistant manages the layout and graph history. The Pi renders the screen and runs its own rules.

[Panel guide](docs/PANEL.md) · [Releases](https://github.com/HyenaPirate/lisu-epaper-display-ha/releases) · [Pi installation](https://github.com/HyenaPirate/lisu-epaper-display/blob/main/docs/INSTALL.md)

## Install through Marketplace

Tested with Home Assistant Container 2026.12.3. Configure the MQTT integration on the same broker as the Pi. Use a private network and restrict MQTT access. The display's panel topics allow commands and file edits.

1. Open **Settings → Marketplace → Add from link**. Connect GitHub when prompted.
2. Enter `https://github.com/HyenaPirate/lisu-epaper-display-ha` and choose **Integration** if asked.
3. Install the release and restart Home Assistant. Refresh the browser.
4. For a new display, go to **Settings → Devices & services → Add integration** and search for **E-paper Display by Lisu**. Use the Pi's MQTT topic root, normally `epaper-display`.
5. Open **E-Paper Displays** in the sidebar with an administrator account. Confirm the device is online and try switching an LED.

**Migrating an existing entry?** Back up HA and media first. Keep the existing entry and topic root so the dashboard, graph history, devices and automations retain their associations. If installation reports a file conflict, review it before removing anything.

On older HA versions with HACS, add this repository as an Integration under custom repositories. For manual installation, extract the contents of the release asset `epaper_display.zip` directly into `/config/custom_components/epaper_display/`. Check that manifest.json is immediately inside that folder. Restart HA. Manual file copies alone do not set up Marketplace tracking.

## Try a dashboard

Open **Modes → Dashboard**, add a text block and choose a sensor entity. Save the layout and select **Apply & switch**. Use **Render on Pi** to check how the Pi draws the layout and **Show current Pi screen** to inspect the last hardware frame. A saved layout can be waiting for a refresh.

For media transfers, provide persistent writable storage at `/media` and a reachable HA origin. See the [panel guide](docs/PANEL.md) for graph retention, file sync, automation examples and the live console.

## Two update channels

| Update | Where it runs | How to apply |
| --- | --- | --- |
| E-paper Display by Lisu | Home Assistant | Install the Marketplace update under **Settings → Updates**, restart HA and refresh the browser |
| Pi software | Raspberry Pi | Use **Check Pi updates** on the device, then install the available Pi software update |

Marketplace checks linked custom repositories periodically. Discovery may take up to 48 hours. Keep GitHub connected. The Pi checks independently and downloads its signed release. It may disconnect during startup and runs a 60-second trial after its first successful frame. The Pi can also install automatically if configured. Skipping a version in HA does not override that setting.

## Development

Edit the component under `custom_components/epaper_display/`. With Python and Node.js installed, run the following from the repository root.

```bash
python tools/check.py
python tools/check_update.py
```

Use a branch for unfinished work. A release push to main runs the tests, stamps the next patch version into a tagged child commit, updates frontend version references and publishes the ZIP and checksums. VERSION sets the minimum version. Leave manifest and cache versions to the release workflow for normal patches.

[Home Assistant Marketplace documentation](https://www.home-assistant.io/integrations/marketplace/)
