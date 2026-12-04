import { describe, expect, test, vi } from "vitest";

// The test environment sets neither GOOGLE_CLIENT_ID nor FACEBOOK_APP_ID, so
// both providers count as switched off.
describe("social sign-in that isn't configured", () => {
  test.each(["google", "facebook"])("%s refuses tokens without contacting anyone", async (p) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { verifySocialToken } = await import("../utils/socialVerify.js");

    // Without its client id, Google's library would skip the audience check
    // and accept a token minted for any app.
    await expect(verifySocialToken(p, "any-token")).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
