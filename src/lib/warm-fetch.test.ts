import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeFetch, warmFetch } from "./warm-fetch";

describe("warm fetch", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("uses the early response once", async () => {
    warmFetch("/a");
    warmFetch("/a");
    await takeFetch("/a");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await takeFetch("/a");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not use an old response", async () => {
    warmFetch("/b");
    vi.advanceTimersByTime(10_001);
    await takeFetch("/b");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("asks again when the early request failed", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    warmFetch("/c");
    expect(await (await takeFetch("/c")).text()).toBe("ok");
  });
});
