import { describe, expect, it } from "vitest";
import { parseVehicleToolList, vehicleCsv } from "./vehicleCsv";

const van = { id: 2, name: "Bus 2" };
const id = "550e8400-e29b-41d4-a716-446655440000";

describe("bus inventory batch tools and CSV", () => {
  it("uses one nonblank line per tool without merging separate tools with the same name", () => {
    expect(parseVehicleToolList(" Säge\r\n\nSäge\n Maschine, groß ")).toEqual(["Säge", "Säge", "Maschine, groß"]);
  });
  it("rejects empty or invalid bulk entries before any write", () => {
    expect(() => parseVehicleToolList("\r\n")).toThrow();
    expect(() => parseVehicleToolList("a".repeat(121))).toThrow();
    expect(() => parseVehicleToolList(Array(251).fill("a").join("\n"))).toThrow();
  });
  it("exports the actual bus, quoted names and password-protected QR links", () => {
    const result = vehicleCsv([{ id, name: 'Säge, 7" groß', vehicle_id: 2 }], [van]);
    expect(result).toBe('\uFEFFWerkzeug,Bus,QR-Link\r\n"Säge, 7"" groß","Bus 2","https://zeiterfassung-rho.vercel.app/#/bus-inventar?w=550e8400-e29b-41d4-a716-446655440000"\r\n');
  });
  it("escapes leading spreadsheet formulas, and does not invent an unknown bus", () => {
    expect(vehicleCsv([{ id, name: "=1+2", vehicle_id: 2 }], [van])).toContain(`"'=1+2"`);
    expect(() => vehicleCsv([{ id, name: "Säge", vehicle_id: 3 }], [van])).toThrow();
  });
});
