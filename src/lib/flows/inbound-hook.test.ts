import { describe, expect, it } from "vitest";
import { flattenVars, readHookBody } from "./inbound-hook";

describe("readHookBody", () => {
  it("reads phone, name and every other value", () => {
    expect(readHookBody({ phone: "+974 5550 0101", name: "Sara", order: { id: 7 } }, {})).toEqual({
      phone: "+97455500101",
      name: "Sara",
      vars: { phone: "+974 5550 0101", name: "Sara", order_id: "7" },
    });
  });

  it("follows the chosen paths and adds the country code", () => {
    const body = { customer: { mobile: 501234567, full_name: "Omar" } };
    const cfg = { phone_path: "customer.mobile", name_path: "customer.full_name", dial_code: "971" };
    expect(readHookBody(body, cfg)).toMatchObject({ phone: "+971501234567", name: "Omar" });
  });

  it("gives no phone for anything that isn't one", () => {
    expect(readHookBody({ phone: "call me" }, {}).phone).toBeNull();
    expect(readHookBody(null, {}).phone).toBeNull();
    expect(readHookBody([1, 2], {}).phone).toBeNull();
  });
});

describe("flattenVars", () => {
  it("keeps names usable in {{vars.x}} and bounds how much it takes", () => {
    expect(flattenVars({ "Order no.": 5, items: [{ sku: "A" }], none: null })).toEqual({
      Order_no: "5",
      items_0_sku: "A",
    });
    const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(flattenVars(many)).length).toBeLessThanOrEqual(60);
  });
});
