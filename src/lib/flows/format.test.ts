import { describe, expect, it } from "vitest";
import { formatDateValue, nextWaitUntil, parseLooseDate } from "./format";

const QATAR = "Asia/Qatar"; // UTC+3, no clock changes
const now = new Date("2026-12-24T15:30:00Z"); // Thu 18:30 in Qatar

describe("nextWaitUntil", () => {
  it("waits until later today when the time is still to come", () => {
    expect(nextWaitUntil({ time: "20:00", days: [], timezone: QATAR }, now).toISOString()).toBe(
      "2026-12-24T17:00:00.000Z",
    );
  });

  it("goes to tomorrow when the time has passed, and never returns now", () => {
    expect(nextWaitUntil({ time: "09:00", days: [], timezone: QATAR }, now).toISOString()).toBe(
      "2026-12-25T06:00:00.000Z",
    );
    expect(nextWaitUntil({ time: "18:30", days: [], timezone: QATAR }, now).toISOString()).toBe(
      "2026-12-25T15:30:00.000Z",
    );
  });

  it("skips days that aren't picked", () => {
    expect(nextWaitUntil({ time: "09:00", days: ["sun"], timezone: QATAR }, now).toISOString()).toBe(
      "2026-12-27T06:00:00.000Z",
    );
    expect(nextWaitUntil({ time: "09:00", days: ["thu"], timezone: QATAR }, now).toISOString()).toBe(
      "2026-12-31T06:00:00.000Z",
    );
  });

  it("keeps the wall time across a clock change", () => {
    const beforeChange = new Date("2026-03-28T12:00:00Z");
    expect(
      nextWaitUntil({ time: "09:00", days: [], timezone: "Europe/London" }, beforeChange).toISOString(),
    ).toBe("2026-03-29T08:00:00.000Z");
  });
});

describe("parseLooseDate", () => {
  it("reads the day before the month", () => {
    expect(parseLooseDate("05/03/2027", QATAR)?.toISOString()).toBe("2027-03-04T21:00:00.000Z");
    expect(parseLooseDate("5-3-2027 2:15 pm", QATAR)?.toISOString()).toBe("2027-03-05T11:15:00.000Z");
  });

  it("respects a zone that is written in the date", () => {
    expect(parseLooseDate("2027-03-05T10:00:00Z", QATAR)?.toISOString()).toBe("2027-03-05T10:00:00.000Z");
  });

  it("refuses text and impossible dates", () => {
    for (const bad of ["tomorrow", "31/02/2027", "2027-13-01", "12345", ""]) {
      expect(parseLooseDate(bad, QATAR)).toBeNull();
    }
  });
});

describe("formatDateValue", () => {
  it("formats a date for people", () => {
    expect(formatDateValue("2027-03-05", "dddd, D MMMM", QATAR, now)).toBe("Friday, 5 March");
    expect(formatDateValue("2027-03-05 14:05", "D MMM YYYY", QATAR, now)).toBe("5 Mar 2027");
    expect(formatDateValue("2027-03-05 14:05", "h:mm A", QATAR, now)).toBe("2:05 PM");
  });

  it("uses the current time when no date is given", () => {
    expect(formatDateValue("", "DD/MM/YYYY HH:mm", QATAR, now)).toBe("24/12/2026 18:30");
  });

  it("keeps an answer that isn't a date", () => {
    expect(formatDateValue("next week", "DD/MM/YYYY", QATAR, now)).toBe("next week");
  });
});
