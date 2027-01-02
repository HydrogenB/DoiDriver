# Universal OBD — device verification

The default connection uses read-only Mode 01 on ELM327-compatible OBD-II adapters. Initialization uses ATZ, ATE0, ATL0, ATH1, ATAT1 and ATSP0. PID discovery reads 0100, 0120 and 0140 as advertised. A missing first bitmap triggers a retry with ATH0. A broken bitmap can be recovered by verifying standard PIDs directly. After two rounds with valid data the reader tries at most one unlisted priority PID per round. Only a valid reply promotes that PID into regular polling. Engine coolant and engine oil are separate readings from 0105 and 015C.

The parser handles single-frame responses for the dashboard, including headerless data, standard 11-bit and 29-bit CAN OBD responses, and common three-byte legacy headers. It keeps a consistent responding ECU per PID for the session. Conflicting anonymous replies, wrong PIDs and incomplete frames are discarded. No batch, VIN, DTC clearing or arbitrary manufacturer commands are used. Repeated missing readings back off per PID. Log the actual sample intervals on slow protocols.

The optional Mazda 2 automatic transmission setting enables one manufacturer-specific read. Enable it only for a matching vehicle. Verify the temperature against a trusted scanner before relying on the display. The [Mazda 2 parameter list](https://pelican.clutch.engineering/cars/mazda/2/parameters) documents DID 1E1C but lacks confirmation for 2018. Bluetooth remembers this choice per adapter. Turn it off before moving the adapter to another car. Web Serial requires opting in again on each connection.

Verify that ATDPN reports 6 or A6. ATH1 and ATSH7E1 target the transmission module. The only extended query is 221E1C. Check for a single frame from 7E9 with a 05 length, 62 1E 1C response and signed big-endian temperature in sixteenths of a degree Celsius. ATSH7DF and the session's previous ATH1 or ATH0 setting restore functional polling. A missing or mismatched reply must leave the temperature unavailable. Check that standard readings continue and that turning the option off stops extended queries.

## Hardware matrix

Record phone OS, adapter model, vehicle model/year, protocol and supported PID bitmap for each run. Exclude VIN, addresses and exact coordinates from issue reports.

- Android Classic — pair a Bluetooth SPP device in phone settings and select the paired device in OBD.
- Android and iOS BLE — select a UART adapter with a supported service (FFF0, FFE0, FFB0, 18F0 or Nordic UART) and a writable and notifying characteristic.
- Browser — use HTTPS or localhost. Test BLE on a browser with Web Bluetooth and Classic on a desktop browser with Bluetooth RFCOMM over Web Serial. Web Serial requires a fresh port selection. A browser without either API must retain GPS and offline replay.
- First field vehicle is a 2018 Mazda2 Skyactiv-G. Verify at least two other makes and both Bluetooth transports before claiming cross-brand support.

## Field checks

1. With the vehicle stationary, compare RPM, load, speed, coolant and voltage with a trusted scan tool in separate sessions. Verify that missing readings disappear and valid zero readings remain visible.
2. Check all dashboards, Thai and English, day and night, and map metric selection. Close and reopen the app, test remembered device access, then disconnect explicitly and confirm auto-connect stops.
3. Start recording and disconnect the adapter. GPS must continue. OBD values older than five seconds expire. Restore the adapter and check the time gap in the CSV.
4. With a passenger operating the app, test screen-off recording for ten minutes. Compare timestamps and gaps in GPS and OBD separately. OBD polling currently depends on WebView scheduling. Screen-off continuity has not been established.
5. Stop the trip. Scrub the timeline, inspect load and coolant colours, and tap peaks. Export JSON, ZIP and OBD CSV. Reopen the ZIP on a second device. Compare timestamped samples and check the optional Performance overlay in the rendered MP4.
6. Delete the test trip and verify its samples disappear. Confirm old GPS archives still import and export.

## Android background checks

The Android foreground service owns one Classic or BLE connection and reads while the WebView is hidden. Its notification is separate from GPS recording. A recent window and connection fuel totals stay in memory. Only an active trip receives timestamped SQLite samples. The trip reader combines these with previously imported or older IndexedDB data.

With the car parked, repeat with each supported adapter type.

1. Connect without recording, switch apps and lock the screen. Return after two minutes. Check the live values and recent graph. Verify no new trip was created.
2. Start recording, note the lock and unlock times, and keep the screen off for at least five minutes. Unlock, stop recording, and check the timestamps in the exported OBD CSV across the entire interval. Compare with an equivalent foreground run. Check gaps, repeated rows and the fuel coverage time.
3. Disconnect OBD from settings during a GPS recording. Verify the OBD notification goes away, GPS continues and the next trip receives no readings from the previous trip. Verify reconnect after a brief signal loss and that a manual disconnect stays disconnected.
4. Repeat with battery saver enabled. Record phone, OS and battery restrictions with the results. Force-stop and process termination end the connection.

## Interpretation

OBD values are stored locally as UTC milliseconds, metric and value. Speed is km/h, temperatures °C, fuel rate L/h, MAP kPa, MAF g/s, voltage V, engine speed rpm, and load, throttle and fuel level are percentages. Fuel estimates integrate reported fuel rate only over adjacent samples at most five seconds apart. The price is the current local price setting. Climb estimates use sampled ascending intervals only. Map colours are relative to the selected trip. Grey marks missing data.

Manufacturer-specific channels, Wi-Fi and EV profiles, background delivery guarantees and a dedicated Android Auto telemetry UI remain outside the verified adapter set.
