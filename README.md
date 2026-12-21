# E-paper Display by Lisu for Home Assistant

Manage the [Raspberry Pi display](https://github.com/Hyenapirate/lisu-epaper-display) over MQTT. The integration adds a dashboard editor, file library, device controls, graph sampling and a Pi software update entity.

## Installation and upgrades

1. Configure Home Assistant MQTT on the same broker as the Pi.
2. In HACS add https://github.com/Hyenapirate/lisu-epaper-display-ha as a custom repository, type Integration. Download the latest tagged release and restart Home Assistant. For manual installation, copy custom_components/epaper_display into the HA configuration directory under custom_components. The epaper_display.zip release asset contains the contents of that component folder.
3. Add E-paper Display by Lisu under Devices & services. Reuse an existing entry when migrating. Keep its original MQTT root, normally epaper-display. Open E-Paper Displays in the sidebar with an administrator account.
4. HACS tracks this integration. The separate Pi software entity tracks the device application. Press Check Pi updates on the device or run update_check in the Pi console. Choose an available Pi update in Settings → System → Updates. This sends a version request through MQTT. The Pi downloads and verifies its own release. It may temporarily go offline during restart. Confirmation includes a 60-second startup trial.
5. Pi update support requires a protocol 1 updater on the device. Notify is the default policy. If the device is configured for independent automatic installs, skipping an update in HA does not disable that policy.

## Publication

Push to main to run checks, generate a versioned release commit and publish a GitHub Release. Use feature branches for work in progress. VERSION is the minimum release version. The first release is 3.0.0, followed by patch increments unless a higher floor is configured. The generated tag contains matching manifest and frontend asset versions. No bot commit to main is needed. HACS installs from the tagged component tree. Add the custom repository once to enable tracking.

## Media prerequisites

The HA container needs writable persistent storage at /media. Check the server with `sudo docker inspect homeassistant --format '{{range .Mounts}}{{println .Source "->" .Destination .RW}}{{end}}'`. The expected mount is /srv/media -> /media true. A directory inside the container alone will not persist across container replacement.

The Pi uses http://<mqtt_broker>:8123 by default. If HA lives elsewhere, set EPAPER_HA_URL in the Pi service environment to the reachable origin, e.g. "http://192.168.0.144:8123", or set EPAPER_HA_URL in the service environment. HTTPS requires a trusted certificate. Use a trusted LAN and restrict MQTT publish/subscribe permissions to the intended clients. The panel MQTT channel controls file writes and removals. Playback and stop are now also available as remote actions. HTTP transfers use one-use 60-second tickets. Plain HTTP does not encrypt media.

## Calendar and graph blocks

In Modes → Dashboard, choose calendar for a monthly grid with today highlighted. Default weekday and −1 opacity inherit the Pi Calendar settings. Set opacity to 0 to hide adjacent dates or 100 to show solid digits. A block smaller than 140 × 112 pixels shows today's date. Calendar uses Pi local time and updates on the next dashboard render.

Choose graph and select a numeric HA entity. Set the sample interval in minutes (1–1440) and the number of readings to keep (2–288 per graph, up to 1440 across the layout). Defaults are 15 minutes and 96 readings. The header shows the last sampled reading. The unit override only changes its label. The browser shows a summary. Use Render on Pi for a snapshot of the saved history. Start with a one-minute interval for testing.

HA samples on layout save and then at interval boundaries measured from Unix time. Samples contain full timestamps. No earlier Recorder history is imported. Missing numeric states appear as gaps. HA stores bounded series in .storage/epaper_display.graphs.<entry_id> using its storage helper, with a brief write delay. A sudden HA power cut may lose the latest unsaved reading. Sampling continues while the display is offline or in another mode. The Pi gets history on reconnect. After a Pi reboot without HA the graph waits for reconnection.

Graphs for the same entity and interval share the longest retained history within this display. Changing the title, position or block ID keeps it. Removing the last matching graph or changing its entity or interval drops that series on save. A sensor unit change also starts a fresh series. Time labels use Pi local time. If the graph crosses midnight, the leading number is the day of the month. Enable immediate refresh for updates on each sample, subject to Pi cooldowns. Otherwise the normal dashboard refresh interval applies.

## Weather dashboard block

Open Modes → Dashboard and select weather as the block type. Set one city per block, e.g. London, GB. Blank uses the first city configured for Weather. Choose 0 for current conditions only or 1–8 upcoming four-hour slots in Pi local time. Narrow blocks reduce the column count automatically. The rain toggle shows probability when there is enough height. The browser displays a placeholder. Render on Pi fetches the actual forecast. If it still says loading, retry after a few seconds.

The Pi uses the existing Open-Meteo source. At each dashboard render it checks whether the Weather update interval has elapsed. It shares requests across blocks and caches forecasts in storage/data/dashboard_weather.json. A failed fetch retries after five minutes on the next render. Observations older than 24 hours are hidden.

## Files

Choose Files in the sidebar editor. The category and search controls only filter the list. Desktop uploads sort each file by extension. JSON with a nonempty images array of up to 500 relative image paths and a file size up to 1 MiB goes to images/. Other JSON goes to files/. Upload from the desktop or use Samba. Refresh after external changes. HA paths are relative to /media/epaper and Pi paths to storage/assets.

- images/ accepts PNG, JPG, JPEG, BMP, GIF, WebP and slideshow JSON.
- audio/ accepts WAV, MP3, FLAC, OGG and AIFF. Actual playback depends on the Pi's SoX codecs.
- files/ holds custom JSON and other data. Use Sync to Pi for these files. The app does not execute them or import them as settings.
- A single upload or transfer can be up to 64 MiB. Subfolders are supported. Hidden paths and symlinks are excluded.

The Files tab previews HA images and sounds in the browser. The Pi copy stays local for offline playback. For a dashboard, add an Image block, choose a file and click Render on Pi or Save layout. For Picture, choose an image or a slideshow. In Events choose audio_play_sound and select a filename. For mode_temporary use Custom on overrides to select picture_image, or Custom on audio for a sound. The picker preserves other JSON override fields. In Device, select audio_play_sound to play a file on the Pi. Use wait=false for nonblocking playback.

Example images/trip.json referencing two files relative to images/

```json
{"images":["album/lake.png","city.jpg"],"interval":300,"sizing":"fit","dither":true}
```

Saving a layout, rule or picture setting, rendering a preview or sending a media action from HA checks the referenced files first. The slideshow is copied after its dependencies. The Pi verifies SHA-256 before replacing each file. A failed transfer can leave earlier files cached. Local console and locally triggered rules use local copies directly. Use Sync to Pi before referencing a new file from the Pi console.

The integration checks used and previously linked copies when the display reports online and every 15 minutes while online. Sync used & updated runs this check on demand. A conflict indicates a different untracked local copy. Review it before choosing Replace Pi copy. Deleting the HA source leaves the local copy. Files in saved rules, Picture settings, slideshows or the saved dashboard are protected against manual removal. Unsaved drafts and arbitrary filenames inside custom JSON are outside this check. Changes appear on the next render or playback.

## Automations

Open Settings → Devices & services → E-Paper Display by Lisu and select the display. Each configured MQTT root has one device. The sidebar editor and existing MQTT services remain available.

For a high temperature warning, create an automation in Settings → Automations & scenes. Choose a numeric state trigger, select the thermometer temperature entity and enter 25 in Above for a Celsius sensor. Add Light → Turn on and select the LED 3 entity under your display. Target the individual light to avoid switching all indicators. Use Run actions to test the output independently of the trigger.

A second automation using Below 24 and Light → Turn off gives the indicator a one-degree buffer. These triggers react to crossings. For an indicator that must recover after reconnect, also check the current temperature when the LED becomes available. Avoid controlling the same LED from a conflicting local rule.

## Entities

- Seven lights cover the red, blue and five white LEDs. Turn on gives steady light. Blink repeats until stopped. Flash uses 0.5 or 2 seconds. The led_state attribute also reports animations started on the Pi. During a whole-panel animation, an individual command can interrupt the animation.
- Mode selects Clock, Dashboard or OfflineDashboard with existing settings. It follows the active mode, which can lag behind a request during cooldown. Beep uses the Pi audio defaults.
- Four binary sensors report whether each physical button is down. Trigger on off to on for one action per press. The matching event entities report press_start, held every full second and press_end. Audio playing is another binary sensor.
- Temperature, humidity and pressure come from the Pi BME280. To collect regular readings in every mode, enable sensor_background_measure under Settings → Sensors in the sidebar, save and restart the Pi app. For an immediate test, use sensor_read_all in Device → Open console. External HA thermometers work independently of this setting.
- Diagnostics cover CPU, RAM, disk, uptime, sampling, BME280 availability, mode switching, display activity and refresh status.

Commands use the existing action/set and action/result topics. HA waits up to ten seconds for a matching Pi reply. It does not retry commands on timeout. Entity values follow Pi reports, including changes made with local rules or the console. An absent reading is unknown. An offline display is unavailable.

## Controls

Modes opens on Dashboard. Browser is the default renderer. Choose Pi, then click Render on Pi for a snapshot of the draft, including unsaved settings and layout changes. The dashboard uses current HA entity readings. OfflineDashboard uses the latest cached Pi sensor readings. Click again to update the snapshot. Switch to Browser for grid editing. Show current Pi screen fetches the last successful hardware frame separately.

Save layout stores the dashboard in HA. Save settings only writes the existing Pi settings store. Apply & switch requests the selected mode after confirmation.

Device → Open console runs the same KeyboardManager as the Pi terminal, with an independent prompt and live application logs. Try help, rules, settings or mode_status. Empty Enter accepts menu defaults. Up and Down recall commands. Use exit or Close console to end your session. Commands and edits take effect on the shared device. Closing a console does not undo actions already submitted. Use Reload from Pi if the settings or rule editor contains an older draft.

The console stays open across panel tabs. Leaving the panel or changing displays closes it. If the browser disappears without sending a close message, the Pi expires the session after three minutes without contact. A suspended browser tab can also expire. Console output stays in memory. Up to four sessions can be active.

The sidebar requires an HA administrator. Any MQTT client allowed to publish to the display's panel/request topic can run app commands and edit settings and rules. The panel/reply topic carries results including screen images.

## Editing

Choose a display. The panel loads its saved layout via get_status. Select a block on the preview or by ID below it. Click an empty cell or drag across a free area for a text block, then select its type. Drag a block to move it or drag its bottom right corner to resize. For small blocks use the numeric controls. Grid settings preserve existing positions. The editor flags collisions and out-of-bounds blocks. Use Undo to reverse edits. Disable Grid & selection to hide guides. Grids above 12,000 cells omit empty guides.

Choose an entity opens a searchable list with area and domain filters. Use parts of names in any order, with or without Polish diacritics. Device and area matching uses metadata supplied by HA. Arrow keys move through results, Enter selects and Escape cancels. Values reflect the moment the picker opened. Leave a text block's entity empty for a static note. Changes commit on leaving a field. Save layout calls set_dashboard with the entire draft. Reload fetches HA's stored copy. Save before navigating away, as drafts exist only in the open editor. The panel checks for intervening edits before saving but two simultaneous saves can still race. The last reported availability is a snapshot. Preview values use HA states and browser time. Text wrapping, fonts, rounding and clock time may differ on the Pi. Saving confirms storage in HA, not physical refresh.

