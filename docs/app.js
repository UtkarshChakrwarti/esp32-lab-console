import { DEFAULT_DEVICE_URL, DeviceAPI, parsePorts } from "./api.js";
const $ = (id) => document.getElementById(id);
let api = null,
  busy = false,
  generation = 0;
const session = {
  started: new Date().toISOString(),
  status: null,
  wifi: [],
  ble: [],
  host: "",
  ports: [],
  checks: [],
};
$("address").value = DEFAULT_DEVICE_URL;
function notice(text, error = false) {
  $("notice").textContent = text;
  $("notice").classList.toggle("error", error);
}
function controls() {
  document
    .querySelectorAll(".device-action")
    .forEach((b) => (b.disabled = !api || busy));
  $("connect").disabled = busy;
  $("disconnect").hidden = !api;
  $("token").disabled = !!api;
  $("address").disabled = !!api;
  $("export").disabled = !session.status;
  $("connection-state").textContent = api
    ? busy
      ? "Checking…"
      : "Connected"
    : "Disconnected";
  $("connection-state").classList.toggle("online", !!api);
}
function renderStatus(s) {
  session.status = s;
  $("device-name").textContent = s.name;
  $("device-meta").textContent = `${s.chip} · firmware ${s.version}`;
  $("ap-ip").textContent = s.apIP;
  $("client-count").textContent =
    `${s.clients} hotspot client${s.clients === 1 ? "" : "s"}`;
  $("station-ip").textContent = s.stationConnected ? s.stationIP : "Not joined";
  $("station-name").textContent = s.stationConnected
    ? s.stationSSID
    : "Hotspot only";
  $("heap").textContent = `${Math.round(s.heap / 1024)} KB`;
  $("uptime").textContent =
    `Uptime ${Math.floor(s.uptime / 60)}m ${s.uptime % 60}s`;
  controls();
}
function cell(value, className = "") {
  const td = document.createElement("td");
  td.textContent = String(value ?? "—");
  if (className) td.className = className;
  return td;
}
function identity(primary, secondary) {
  const td = cell(primary),
    small = document.createElement("span");
  small.className = "secondary";
  small.textContent = secondary;
  td.append(small);
  return td;
}
function table(id, rows, columns, empty) {
  const tbody = $(id);
  tbody.replaceChildren();
  if (!rows.length) {
    const row = document.createElement("tr"),
      td = cell(empty, "empty");
    td.colSpan = columns;
    row.append(td);
    tbody.append(row);
  } else
    for (const cells of rows) {
      const row = document.createElement("tr");
      row.append(...cells);
      tbody.append(row);
    }
}
function renderResults(r) {
  session.wifi = r.wifi;
  session.ble = r.ble;
  session.host = r.host;
  session.ports = r.ports;
  table(
    "wifi-body",
    r.wifi.map((n) => [
      identity(n.ssid || "(hidden SSID)", n.bssid),
      cell(n.channel),
      cell(`${n.rssi} dBm`),
      cell(
        n.security,
        ["Open", "WEP", "WPA"].includes(n.security) ? "warning" : "",
      ),
    ]),
    4,
    "No access points observed.",
  );
  table(
    "ble-body",
    r.ble.map((d) => [
      identity(d.name || "(unnamed)", d.address),
      cell(`${d.rssi} dBm`),
      cell(d.service || "Not advertised"),
    ]),
    3,
    "No BLE advertisements observed.",
  );
  table(
    "ports-body",
    r.ports.map((p) => [
      cell(r.host),
      cell(p.port),
      cell(
        p.connected ? "Connected" : "No connection",
        p.connected ? "good" : "",
      ),
      cell(`${p.elapsedMs} ms`),
    ]),
    4,
    "No host checks yet.",
  );
}
async function action(fn) {
  if (busy || !api) return;
  busy = true;
  controls();
  try {
    await fn(api, generation);
  } catch (e) {
    notice(e.message, true);
  } finally {
    busy = false;
    controls();
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitForJob(device, current) {
  for (let i = 0; i < 30; i++) {
    await sleep(700);
    if (current !== generation) return;
    const r = await device.request("results");
    if (r.job === 0) {
      if (r.error) throw new Error(r.error);
      renderResults(r);
      renderStatus(await device.request("status"));
      return r;
    }
  }
  throw new Error(
    "The check is taking longer than expected. Refresh status before trying again.",
  );
}
async function scan(kind) {
  await action(async (device, current) => {
    notice(`${kind === "wifi" ? "Wi-Fi" : "BLE"} discovery running…`);
    await device.request(`${kind}/scan`, {});
    const r = await waitForJob(device, current);
    if (!r) return;
    const count = r[kind].length,
      now = new Date().toISOString();
    session.checks.push({ kind, at: now, count });
    $(`${kind}-meta`).textContent =
      `${count} observation${count === 1 ? "" : "s"} · ${new Date().toLocaleTimeString()} · passive discovery`;
    notice(`${kind === "wifi" ? "Wi-Fi" : "BLE"} discovery complete.`);
  });
}
$("connect-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (api || busy) return;
  busy = true;
  controls();
  notice("Connecting to the ESP32…");
  try {
    const device = new DeviceAPI($("address").value, $("token").value);
    const status = await device.request("status");
    if (status.version !== "0.1.0")
      throw new Error(
        "Firmware version mismatch. This console expects Lab Console 0.1.0.",
      );
    api = device;
    generation++;
    renderStatus(status);
    renderResults(await device.request("results"));
    notice("Connected. Select a discovery or host check to begin.");
  } catch (error) {
    api = null;
    notice(error.message, true);
  } finally {
    busy = false;
    controls();
  }
});
$("disconnect").addEventListener("click", () => {
  generation++;
  api = null;
  $("token").value = "";
  notice("Disconnected. The access token has been cleared from this console.");
  controls();
});
$("refresh").addEventListener("click", () =>
  action(async (device) => {
    renderStatus(await device.request("status"));
    renderResults(await device.request("results"));
    notice("Device status refreshed.");
  }),
);
$("scan-wifi").addEventListener("click", () => scan("wifi"));
$("scan-ble").addEventListener("click", () => scan("ble"));
$("host-form").addEventListener("submit", (e) => {
  e.preventDefault();
  action(async (device, current) => {
    const ports = parsePorts($("ports").value),
      host = $("host").value.trim();
    if (
      !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      host.split(".").some((n) => Number(n) > 255)
    )
      throw new Error("Enter the IPv4 address of your lab host.");
    notice(`Checking ${host}…`);
    await device.request("host/check", { host, ports: ports.join(",") });
    await waitForJob(device, current);
    session.checks.push({
      kind: "tcp",
      host,
      ports,
      at: new Date().toISOString(),
    });
    notice("Host check complete. Review connection results below.");
  });
});
$("join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  action(async (device) => {
    try {
      await device.request("network/join", {
        ssid: $("ssid").value,
        password: $("wifi-password").value,
      });
      notice(
        "Joining the lab network. Wait a few seconds, then refresh status. The hotspot may briefly change channel.",
      );
    } finally {
      $("wifi-password").value = "";
    }
  });
});
$("leave").addEventListener("click", () =>
  action(async (device) => {
    await device.request("network/leave", {});
    renderStatus(await device.request("status"));
    notice(
      "Lab network disconnected. The management hotspot remains available.",
    );
  }),
);
$("export").addEventListener("click", () => {
  const report = {
    schema: "esp32-lab-console/v1",
    exported: new Date().toISOString(),
    ...session,
    notes: $("notes").value,
    limitations: [
      "Discovery observations are not proof of vulnerabilities.",
      "No TCP connection does not distinguish closed, filtered, unreachable, or timeout.",
      "BLE addresses can rotate.",
      "Results are capped at 48 Wi-Fi and 48 BLE observations per discovery.",
    ],
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `esp32-lab-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notice("Session report downloaded.");
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("./sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      $("cache-state").textContent = "Offline interface ready";
    })
    .catch(() => {
      $("cache-state").textContent = "Offline cache unavailable";
    });
} else $("cache-state").textContent = "Offline cache unsupported";
controls();
