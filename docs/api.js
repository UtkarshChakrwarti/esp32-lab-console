export const DEFAULT_DEVICE_URL = "http://192.168.4.1";
export function normalizeAddress(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error(
      "Enter a complete local device address, such as http://192.168.4.1",
    );
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !["", "/"].includes(u.pathname)
  )
    throw new Error("Use a local HTTP address without credentials or a path.");
  const h = u.hostname,
    n = h.split(".").map(Number);
  const ip =
    /^\d{1,3}(\.\d{1,3}){3}$/.test(h) && n.every((x) => x >= 0 && x <= 255);
  const local =
    ip &&
    (n[0] === 10 ||
      (n[0] === 172 && n[1] >= 16 && n[1] <= 31) ||
      (n[0] === 192 && n[1] === 168) ||
      n[0] === 127);
  if (!local && h !== "localhost" && !h.endsWith(".local"))
    throw new Error("Choose a private LAN address or a .local device name.");
  return u.origin;
}
export function parsePorts(value) {
  const parts = value.split(",").map((x) => x.trim());
  if (
    !parts.length ||
    parts.length > 16 ||
    parts.some(
      (x) => !/^\d{1,5}$/.test(x) || Number(x) < 1 || Number(x) > 65535,
    ) ||
    new Set(parts.map(Number)).size !== parts.length
  )
    throw new Error("Enter 1 to 16 unique TCP ports between 1 and 65535.");
  return parts.map(Number);
}
export class DeviceAPI {
  constructor(address, token, fetcher = (...args) => fetch(...args)) {
    this.address = normalizeAddress(address);
    this.token = token.trim();
    this.fetcher = fetcher;
    if (!this.token) throw new Error("Enter the device token from USB.");
  }
  async request(path, values) {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    try {
      const options = {
        method: values === undefined ? "GET" : "POST",
        headers: { "X-Device-Token": this.token },
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
        targetAddressSpace:
          new URL(this.address).hostname === "localhost" ||
          new URL(this.address).hostname.startsWith("127.")
            ? "loopback"
            : "local",
      };
      if (values !== undefined) {
        options.headers["Content-Type"] = "application/x-www-form-urlencoded";
        options.body = new URLSearchParams(values);
      }
      const response = await this.fetcher(
          `${this.address}/api/${path}`,
          options,
        ),
        data = await response.json();
      if (!response.ok)
        throw new Error(
          data.error || `Device returned HTTP ${response.status}`,
        );
      return data;
    } catch (error) {
      console.debug("Device connection:", error.name, error.message);
      if (error.name === "AbortError")
        throw new Error(
          "Device timed out. Reconnect to its Wi-Fi and try again.",
        );
      if (error instanceof TypeError)
        throw new Error(
          "Cannot reach the device. Check Wi-Fi, the address, and browser Local network permission.",
        );
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
