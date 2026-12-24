import { describe, expect, it } from "vitest";
import { isValidCoordinates, readCoordinates } from "./location";

describe("readCoordinates", () => {
  const doha = { latitude: "25.2854", longitude: "51.5310" };
  it.each([
    ["25.2854, 51.5310"],
    ["25.2854,51.5310"],
    ["https://www.google.com/maps/@25.2854,51.5310,15z"],
    ["https://maps.google.com/?q=25.2854,51.5310"],
    ["https://www.google.com/maps/search/?api=1&query=25.2854%2C51.5310"],
    // The pin wins over the centre of the map.
    ["https://www.google.com/maps/place/Shop/@25.1,51.1,17z/data=!4m6!3d25.2854!4d51.5310"],
  ])("reads %s", (text) => {
    expect(readCoordinates(text)).toEqual(doha);
  });

  it("finds nothing in short links, other text or impossible places", () => {
    for (const text of ["https://maps.app.goo.gl/abc123", "Souq Waqif", "", "125.1, 51.2", "%E0%A4%A"]) {
      expect(readCoordinates(text)).toBeNull();
    }
  });
});

describe("isValidCoordinates", () => {
  it("needs both numbers, in range", () => {
    expect(isValidCoordinates("25.2", "51.5")).toBe(true);
    expect(isValidCoordinates("", "51.5")).toBe(false);
    expect(isValidCoordinates("north", "51.5")).toBe(false);
    expect(isValidCoordinates("25.2", "181")).toBe(false);
  });
});
