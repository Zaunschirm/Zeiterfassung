import { describe, expect, it } from "vitest";
import qrCode from "qrcode-generator";
import { parseVehicleToolId, vehicleToolUrl } from "./vehicleLabel";

describe("QR for saved inventory tools", () => {
  const id = "550e8400-e29b-41d4-a716-446655440000";
  it("uses a stable tool ID, without encoding the van or name", () => {
    const url = new URL(vehicleToolUrl(id.toUpperCase()));
    expect(url.origin).toBe("https://zeiterfassung-rho.vercel.app");
    expect(url.hash).toBe(`#/bus-inventar?w=${id}`);
    const qr = qrCode(0, "M");
    qr.addData(url.href);
    qr.make();
    expect(qr.getModuleCount() + 8).toBeLessThanOrEqual(63);
  });
  it("rejects malformed or externally supplied paths", () => {
    expect(parseVehicleToolId(null)).toBeNull();
    expect(parseVehicleToolId("https://example.com")).toBeNull();
    expect(() => vehicleToolUrl(id + "&other=unsafe")).toThrow();
  });
});
