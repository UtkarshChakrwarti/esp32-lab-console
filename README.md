# ESP32 Lab Console

A small, standalone assessment console for an isolated ESP32-C3 lab. A static browser interface talks directly to the board's HTTP API. GitHub Pages serves the interface; it does not relay commands or receive assessment results. This is an independent implementation, not a fork or installation of ESP32WifiPhisher.

## Included

- Passive 2.4 GHz access-point discovery: SSID, BSSID, channel, signal and advertised authentication mode.
- Three-second passive BLE advertisement discovery: address, name, signal and first advertised service UUID when present.
- TCP connection checks for a selected IPv4 host on the board's current subnet, with up to 16 explicitly selected ports. No banner collection or automatic subnet sweeps.
- Device status, optional connection to an isolated lab router, and JSON session reports downloaded in the browser.
- Offline caching of the dashboard assets. The access token, Wi-Fi credentials, and results are never put into the service-worker cache.

## Architecture

```text
GitHub Pages -- HTTPS assets --> Phone browser
Phone browser -- local HTTP API --> ESP32-C3
ESP32-C3 -- passive discovery / explicit TCP checks --> Lab
```

Management hotspot IP is explicitly fixed to **192.168.4.1/24** in `firmware/LabConsole/LabConsole.ino`. The frontend default is `http://192.168.4.1` in `docs/api.js`. Its address field can be changed to the board's router-assigned address when needed.

Allowed website origin is `https://utkarshchakrwarti.github.io`. Change `UI_ORIGIN` and recompile if deploying under another account or custom domain. For local development only, `http://127.0.0.1:8765` and `http://localhost:8765` are also allowed. The firmware rejects other browser origins and requires the generated device token on every API request. CORS is not a substitute for that token.

## Hardware and build

Validated target: ESP32-C3, 4 MB flash, native USB Serial/JTAG.

- Arduino CLI 1.6.0 / Arduino IDE 2.3.11
- Espressif Arduino core **4.0.0** (this release uses the new `BLE.h` API)
- Board: **ESP32C3 Dev Module**
- USB CDC On Boot: **Enabled**
- Partition Scheme: **Huge APP (3MB No OTA/1MB SPIFFS)**

```sh
arduino-cli core update-index --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core install esp32:esp32@4.0.0 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
./scripts/upload.sh /dev/cu.usbmodem101
```

Close any existing Serial Monitor before uploading. The script compiles locally into ignored `build/` and uploads only when compilation passes. The original pre-setup flash backup is kept separately in the local Codex outputs; it is deliberately excluded from this repository.

## Connect

1. Open USB Serial Monitor at **115200 baud**. Send `INFO` followed by a newline.
2. The `CONFIG` line shows the generated hotspot SSID, password, device token, and fixed IP. Credentials are generated on the board and persist in its NVS storage. They are not hardcoded in this repository. Anyone with physical USB access can read them.
3. Open the hosted dashboard while internet access is available. Wait for **Offline interface ready** before changing Wi-Fi networks.
4. Connect the phone to the `ESP32-Lab-…` hotspot. Keep that Wi-Fi connection when Android reports no internet.
5. Return to the dashboard, enter the device token, and select **Connect**. Grant Chrome's local-network permission if prompted.
6. Run discovery manually. For host checks on a router LAN, use **Join a lab Wi-Fi network**, then refresh status. The entered lab credentials are held in RAM until disconnect/reboot; the password field is cleared after submitting.

Current Android Chrome is the intended browser target. Local-network permission and HTTPS-to-local-HTTP access differ across browsers; an HTTP-only local device is not universally reachable from a hosted HTTPS page. Test the actual phone/browser before field use. On desktop Chrome, the local preview below is also available.

## Publish GitHub Pages

Repository: `UtkarshChakrwarti/esp32-lab-console` (private).

In repository **Settings → Pages**, choose **Deploy from a branch → main → /docs** and save. Expected URL:

`https://utkarshchakrwarti.github.io/esp32-lab-console/`

Publishing Pages from a private repository requires an eligible paid GitHub plan. A private source repository does **not** make the Pages website private; access-controlled Pages requires additional GitHub support. The site contains only static interface code and the management address, never the device token or lab reports. The token remains necessary to use the device API.

## Local development and checks

No npm dependencies are required.

```sh
npm test
npm run preview
```

Open `http://127.0.0.1:8765`. Frontend tests cover local-address restrictions, malformed port lists, authentication failures, and direct request headers. Firmware compilation is a separate required hardware check.

USB diagnostic commands: `INFO`, `STATUS`, `WIFI`, `BLE`, `RESULTS`. Discovery starts only after a command or button press. A serial monitor and the uploader cannot own the same port at once.

## Limits

- This is discovery and service exposure assessment, not a complete exploitation suite. No rogue login pages, credential collection, disruption, password recovery, or exploit automation are included.
- ESP32-C3 supports 2.4 GHz Wi-Fi. Wi-Fi/BLE share radio resources. Scans and station channel changes can briefly affect dashboard responsiveness; checks are serialized.
- Discovery reports are capped at 48 Wi-Fi and 48 BLE observations per scan. Names may be hidden or absent, and BLE addresses may rotate.
- The management subnet is 192.168.4.0/24. Use a different subnet for a joined lab router to avoid routing ambiguity.
- A successful TCP connect indicates an exposed listening service. Failed connects do not distinguish closed, filtered, unreachable, or timeout. Discovery and open ports alone do not establish vulnerabilities.
- Reports and session state are kept in the browser tab's RAM until export or reload. Exports can contain network/device identifiers; store them with the assessment records, not in the source repository.
- No cloud relay, remote access, OTA updates, or persistent lab-router passwords are implemented.

## References

- [Espressif Wi-Fi API](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html)
- [ESP32-C3 radio and channel coexistence](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c3/api-guides/wifi-driver/overview.html)
- [Chrome local network access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)
- [GitHub Pages requirements](https://docs.github.com/en/pages/getting-started-with-github-pages)
