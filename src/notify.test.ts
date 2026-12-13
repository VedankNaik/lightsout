import { expect, test } from "vitest";
import { Channel, ping, pingText, toastCommand, type Io } from "./notify.ts";
import type { TaskRecord } from "./task.ts";

type Call = { url: string; init: RequestInit };
function fakeIo(status = 200) {
  const calls: Call[] = [];
  const runs: string[][] = [];
  const io: Io = {
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: status < 400, status };
    }) as unknown as typeof fetch,
    run: async (file, args) => void runs.push([file, ...args]),
  };
  return { io, calls, runs };
}
const ch = (c: object) => Channel.parse(c);

test("on: only channels listening for the state are pinged; the default is waiting, done, stopped", async () => {
  const f = fakeIo();
  const env = { LIGHTSOUT_WEBHOOK_URL: "https://hook/x", LIGHTSOUT_NTFY_TOPIC: "t" };
  const channels = [ch({ kind: "webhook", on: ["done"] }), ch({ kind: "ntfy" }), ch({ kind: "toast", on: ["stopped"] })];
  await ping(channels, "done", "m", undefined, f.io, env);
  expect(f.calls.map((c) => c.url)).toEqual(["https://hook/x", "https://ntfy.sh/t"]);
  expect(f.runs).toEqual([]);
  f.calls.length = 0;
  await ping(channels, "waiting", "m", undefined, f.io, env);
  expect(f.calls.map((c) => c.url)).toEqual(["https://ntfy.sh/t"]);
  await ping(channels, "build", "m", undefined, f.io, env);
  expect(f.calls).toHaveLength(1);
  await ping(channels, "stopped", "m", undefined, f.io, env);
  expect(f.runs).toHaveLength(1);
});

test("on: a channel may listen for any Task state", async () => {
  const f = fakeIo();
  await ping([ch({ kind: "webhook", on: ["build", "verify"] })], "build", "m", undefined, f.io, { LIGHTSOUT_WEBHOOK_URL: "https://hook/x" });
  expect(f.calls).toHaveLength(1);
});

test("message: target, title, state and the link, nothing else", () => {
  const rec = { target: "t", task: { title: "Add a thing", body: "SECRET body" }, waitingFor: { text: "which db?" } } as TaskRecord;
  expect(pingText(rec, "waiting")).toBe("t: Add a thing is waiting");
  expect(pingText(rec, "done", "https://x/pr/1")).toBe("t: Add a thing is done\nhttps://x/pr/1");
});

test("ntfy: POST to server/topic with the link as Click; custom server and topic env", async () => {
  const f = fakeIo();
  await ping([ch({ kind: "ntfy", server: "https://n.example/", topicEnv: "MY_TOPIC" })], "done", "msg", "https://x/pr/1", f.io, { MY_TOPIC: "abc" });
  expect(f.calls).toEqual([{ url: "https://n.example/abc", init: { method: "POST", body: "msg", headers: { Click: "https://x/pr/1" } } }]);
  f.calls.length = 0;
  await ping([ch({ kind: "ntfy" })], "done", "msg", undefined, f.io, { LIGHTSOUT_NTFY_TOPIC: "abc" });
  expect(f.calls[0].init.headers).toEqual({});
});

test("telegram: sendMessage with chat_id and text", async () => {
  const f = fakeIo();
  await ping([ch({ kind: "telegram" })], "waiting", "msg", undefined, f.io, { LIGHTSOUT_TELEGRAM_TOKEN: "123:abc", LIGHTSOUT_TELEGRAM_CHAT: "42" });
  expect(f.calls[0].url).toBe("https://api.telegram.org/bot123:abc/sendMessage");
  expect(f.calls[0].init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
  expect(JSON.parse(f.calls[0].init.body as string)).toEqual({ chat_id: "42", text: "msg" });
});

test("webhook: JSON { text } to the url in the env var", async () => {
  const f = fakeIo();
  await ping([ch({ kind: "webhook", urlEnv: "HOOK" })], "stopped", "msg", undefined, f.io, { HOOK: "https://hooks.slack.com/x" });
  expect(f.calls[0].url).toBe("https://hooks.slack.com/x");
  expect(JSON.parse(f.calls[0].init.body as string)).toEqual({ text: "msg" });
});

test("a missing env var fails that ping with a clear reason, the others still go", async () => {
  const f = fakeIo();
  const errs = await ping([ch({ kind: "telegram" }), ch({ kind: "webhook" })], "done", "m", undefined, f.io, { LIGHTSOUT_TELEGRAM_TOKEN: "t", LIGHTSOUT_WEBHOOK_URL: "https://h" });
  expect(errs).toEqual(["telegram: env var LIGHTSOUT_TELEGRAM_CHAT is not set"]);
  expect(f.calls.map((c) => c.url)).toEqual(["https://h"]);
});

test("a failing HTTP status is a reason that does not leak the token", async () => {
  const errs = await ping([ch({ kind: "telegram" })], "done", "m", undefined, fakeIo(403).io, { LIGHTSOUT_TELEGRAM_TOKEN: "SECRET", LIGHTSOUT_TELEGRAM_CHAT: "1" });
  expect(errs).toEqual(["telegram: HTTP 403"]);
});

test("toast: powershell.exe -NoProfile -Command, message only as base64", async () => {
  const f = fakeIo();
  const message = `a "quoted" it's $(x) \`n\nsecond line\nhttps://x/pr/1`;
  await ping([ch({ kind: "toast" })], "done", message, undefined, f.io, {});
  const [file, flag, cmdFlag, cmd] = f.runs[0];
  expect([file, flag, cmdFlag]).toEqual(["powershell.exe", "-NoProfile", "-Command"]);
  expect(cmd).toBe(toastCommand(message));
  expect(cmd).not.toContain("quoted");
  expect(cmd).not.toMatch(/\n/);
  const b64 = /FromBase64String\('([^']*)'\)/.exec(cmd)![1];
  expect(b64).toMatch(/^[A-Za-z0-9+/=]+$/);
  expect(Buffer.from(b64, "base64").toString("utf8")).toBe(message);
  expect(cmd).toContain("Windows.UI.Notifications.ToastNotificationManager");
});

test("config: a bad kind is rejected", () => {
  expect(() => Channel.parse({ kind: "pigeon" })).toThrow();
});
