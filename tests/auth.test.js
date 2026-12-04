import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import bcrypt from "bcryptjs";
import { startTestServer } from "./support/testServer.js";

// Social tokens are faked: "google:<email>" signs in as that (verified) email.
vi.mock("../utils/socialVerify.js", () => ({
  verifySocialToken: async (provider, token) => {
    const email = token.split(":")[1];
    return { providerId: `${provider}-${email}`, email, emailVerified: true, name: "Owner" };
  },
}));

// Capture the codes and reset links that would be emailed.
const sentCodes = {};
const resetLinks = {};
vi.mock("../utils/emailClient.js", async (importOriginal) => ({
  ...(await importOriginal()),
  sendOtp: async (email, code) => {
    sentCodes[email] = code;
  },
  passwordResetEmail: async (email, url) => {
    resetLinks[email] = url;
  },
}));

let t;
let users;

const PW_ATTACKER = "attacker-pass-1";
const PW_OWNER = "owner-pass-1";

/** An unverified email sign-up, as if someone else registered this address. */
const mkPending = async (email, { createdAt = new Date(), otpExpiry } = {}) => {
  await users.insertOne({
    name: "Someone",
    email,
    password: await bcrypt.hash(PW_ATTACKER, 10),
    authType: "email",
    role: "user",
    isVerified: false,
    otp: { code: 123456, expiry: otpExpiry ?? new Date(Date.now() + 5 * 60 * 1000), attempts: 0 },
    twoFactor: { enabled: true, secret: "ATTACKERSECRET" },
    resetPassword: { token: "attacker-reset", expiry: new Date(Date.now() + 600_000) },
    createdAt,
  });
};

const login = (email, password) =>
  t.api("POST", "/auth/login", { body: { email, password, authType: "email" } });

beforeAll(async () => {
  t = await startTestServer("auth");
  users = t.db.collection("users");
});
afterAll(() => t?.close());

describe("social sign-in on an unverified sign-up", () => {
  test("the provider's owner takes the account over and the old password stops working", async () => {
    const email = "victim1@t.pk";
    await mkPending(email);

    // No "link?" prompt: nobody had proved they own this email yet.
    const r = await t.api("POST", "/auth/social", {
      body: { provider: "google", token: `google:${email}` },
    });
    expect(r.status).toBe(200);
    expect(r.json.token).toBeTruthy();
    expect(r.json.linkRequired).toBeUndefined();

    const doc = await users.findOne({ email });
    expect(doc.isVerified).toBe(true);
    expect(doc.googleId).toBe(`google-${email}`);
    expect(doc.authType).toBe("google");
    expect(doc.password).toBeUndefined();
    expect(doc.otp?.code).toBeUndefined();
    expect(doc.resetPassword?.token).toBeUndefined();
    expect(doc.twoFactor?.enabled).not.toBe(true);
    expect(doc.twoFactor?.secret).toBeUndefined();

    // The person who registered the address can't sign in with their password.
    expect((await login(email, PW_ATTACKER)).status).not.toBe(200);
  });

  test("a verified password account still asks before linking", async () => {
    const email = "verified1@t.pk";
    await users.insertOne({
      name: "Verified",
      email,
      password: await bcrypt.hash(PW_OWNER, 10),
      authType: "email",
      role: "user",
      isVerified: true,
      createdAt: new Date(),
    });
    const r = await t.api("POST", "/auth/social", {
      body: { provider: "google", token: `google:${email}` },
    });
    expect(r.status).toBe(200);
    expect(r.json.linkRequired).toBe(true);
    expect((await users.findOne({ email })).password).toBeTruthy();
  });
});

describe("a pending sign-up for someone else's email", () => {
  const register = (email, password) =>
    t.api("POST", "/auth/register", {
      body: { name: "Owner", email, password, authType: "email" },
    });

  // Replacing a pending sign-up would let a later registrant plant a password
  // for the inbox owner to verify, so signing up again is refused.
  test("signing up again is refused and the pending account is left alone", async () => {
    const email = "victim2@t.pk";
    await mkPending(email, { otpExpiry: new Date(Date.now() - 1000) });

    const r = await register(email, PW_OWNER);
    expect(r.status).toBe(401);
    expect(r.json.error).toMatch(/Forgot password/); // points the owner to the way in
    expect(sentCodes[email]).toBeUndefined();
    expect((await users.findOne({ email })).otp.code).toBe(123456);
  });

  test("its owner takes it over with Forgot password: verified, with their password", async () => {
    const email = "victim3@t.pk";
    await mkPending(email);

    await t.api("POST", "/auth/forgot-password", { body: { email } });
    const token = resetLinks[email]?.split("/reset-password/")[1];
    expect(token).toBeTruthy();

    const r = await t.api("POST", "/auth/reset-password", {
      body: { token, password: PW_OWNER },
    });
    expect(r.status).toBe(200);

    expect((await login(email, PW_OWNER)).status).toBe(200);
    expect((await login(email, PW_ATTACKER)).status).toBe(401);
    const doc = await users.findOne({ email });
    expect(doc.isVerified).toBe(true);
    expect(doc.otp?.code).toBeUndefined();
    expect(doc.twoFactor?.enabled).not.toBe(true);
    expect(doc.twoFactor?.secret).toBeUndefined();
  });

  test("a verified email is still refused", async () => {
    const email = "verified2@t.pk";
    await users.insertOne({
      name: "Verified",
      email,
      password: await bcrypt.hash(PW_OWNER, 10),
      authType: "email",
      role: "user",
      isVerified: true,
      createdAt: new Date(),
    });
    expect((await register(email, "another-pass-1")).status).not.toBe(200);
    expect((await login(email, PW_OWNER)).status).toBe(200);
  });
});

describe("clean-up of unverified sign-ups", () => {
  test("removes them after 24 hours even if codes keep being re-sent", async () => {
    const { cleanupUnverifiedUsers } = await import("../cron/jobs/userCleanUp.cron.js");
    const day = 24 * 60 * 60 * 1000;
    await mkPending("stale@t.pk", { createdAt: new Date(Date.now() - day - 60_000) });
    await mkPending("fresh@t.pk", { createdAt: new Date(Date.now() - 60 * 60 * 1000) });

    await cleanupUnverifiedUsers();

    expect(await users.findOne({ email: "stale@t.pk" })).toBeNull();
    expect(await users.findOne({ email: "fresh@t.pk" })).not.toBeNull();
  });
});
