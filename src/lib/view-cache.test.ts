import { beforeEach, describe, expect, it } from "vitest";
import { claimViewCache, preloadView, recallView, rememberView } from "./view-cache";

describe("view cache", () => {
  beforeEach(() => {
    claimViewCache(null);
    claimViewCache("user-a");
  });

  it("returns what was remembered", () => {
    rememberView("broadcasts", [1]);
    expect(recallView("broadcasts")).toEqual([1]);
    expect(recallView("contacts")).toBeUndefined();
  });

  it("keeps its data when the same user is confirmed again", () => {
    rememberView("broadcasts", [1]);
    claimViewCache("user-a");
    expect(recallView("broadcasts")).toEqual([1]);
  });

  it("never shows one user's data to another", () => {
    rememberView("broadcasts", [1]);
    claimViewCache("user-b");
    expect(recallView("broadcasts")).toBeUndefined();
  });

  it("drops everything on sign-out and stores nothing while signed out", () => {
    rememberView("broadcasts", [1]);
    claimViewCache(null);
    rememberView("contacts", [2]);
    claimViewCache("user-a");
    expect(recallView("broadcasts")).toBeUndefined();
    expect(recallView("contacts")).toBeUndefined();
  });

  it("evicts the least recently written entry when full", () => {
    for (let i = 0; i < 150; i++) rememberView(`k${i}`, i);
    rememberView("k0", 0);
    rememberView("new", 1);
    expect(recallView("k0")).toBe(0);
    expect(recallView("k1")).toBeUndefined();
    expect(recallView("new")).toBe(1);
  });

  it("preloads a screen that has not been opened", async () => {
    await preloadView("contacts", async () => [1]);
    expect(recallView("contacts")).toEqual([1]);
  });

  it("does not let a preload replace what a screen remembered meanwhile", async () => {
    const pending = preloadView("contacts", async () => ["old"]);
    rememberView("contacts", ["fresh"]);
    await pending;
    expect(recallView("contacts")).toEqual(["fresh"]);
  });

  it("drops a preload that finishes after another user signed in", async () => {
    const pending = preloadView("contacts", async () => ["user a"]);
    claimViewCache("user-b");
    await pending;
    expect(recallView("contacts")).toBeUndefined();
  });

  it("ignores a failed preload", async () => {
    await preloadView("contacts", async () => {
      throw new Error("offline");
    });
    expect(recallView("contacts")).toBeUndefined();
  });
});
