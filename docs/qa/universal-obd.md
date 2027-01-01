# Universal OBD — device verification

The current implementation polls standard ELM327-compatible OBD-II adapters. It has no vehicle-specific write operations. Initialization uses ATZ, ATE0, ATL0, ATH0 and ATSP0. PID discovery reads 0100, 0120 and 0140 as advertised. Only supported metrics are polled. Only initialization and Mode 01 readings are permitted.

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

## Interpretation

OBD values are stored locally as UTC milliseconds, metric and value. Speed is km/h, temperatures °C, fuel rate L/h, MAP kPa, MAF g/s, voltage V, engine speed rpm, and load, throttle and fuel level are percentages. Fuel estimates integrate reported fuel rate only over adjacent samples at most five seconds apart. The price is the current local price setting. Climb estimates use sampled ascending intervals only. Map colours are relative to the selected trip. Grey marks missing data.

Manufacturer-specific channels, Wi-Fi and EV profiles, background delivery guarantees and a dedicated Android Auto telemetry UI remain outside the verified adapter set.
