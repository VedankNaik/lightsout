import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { State, TaskRecord } from "./task.ts";

const on = z.array(z.enum(["waiting", "done", "stopped"])).default(["waiting", "done", "stopped"]);

/** One place a ping can go. Secrets are never here, only the names of the env vars that hold them. */
export const Channel = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("toast"), on }),
  z.object({ kind: z.literal("ntfy"), on, server: z.string().default("https://ntfy.sh"), topicEnv: z.string().default("LIGHTSOUT_NTFY_TOPIC") }),
  z.object({ kind: z.literal("telegram"), on, tokenEnv: z.string().default("LIGHTSOUT_TELEGRAM_TOKEN"), chatEnv: z.string().default("LIGHTSOUT_TELEGRAM_CHAT") }),
  z.object({ kind: z.literal("webhook"), on, urlEnv: z.string().default("LIGHTSOUT_WEBHOOK_URL") }),
]);
export type Channel = z.infer<typeof Channel>;

/** What a channel reaches out with. Tests swap it. */
export type Io = { fetch: typeof fetch; run: (file: string, args: string[]) => Promise<unknown> };
const realIo: Io = { fetch: (...a) => fetch(...a), run: promisify(execFile) };

/** "<target>: <title> is <state>", then the link if there is one. No question text, no code. */
export const pingText = (rec: TaskRecord, state: State, link?: string) => `${rec.target}: ${rec.task.title} is ${state}${rec.merged ? ", merged" : rec.mergeHeld ? `, merge held (${rec.mergeHeld})` : ""}${link ? `\n${link}` : ""}`;

const need = (kind: string, name: string, env: NodeJS.ProcessEnv) => {
  const v = env[name];
  if (!v) throw new Error(`${kind}: env var ${name} is not set`);
  return v;
};

async function send(kind: string, io: Io, url: string, init: RequestInit) {
  const res = await io.fetch(url, { method: "POST", ...init });
  if (!res.ok) throw new Error(`${kind}: HTTP ${res.status}`); // not the URL: it holds a token
}

/** The message goes in as base64, so no quote or newline in it can break the PowerShell quoting. */
export function toastCommand(message: string): string {
  const b64 = Buffer.from(message, "utf8").toString("base64");
  return [
    `$m=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))`,
    "[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]",
    "$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent('ToastText01')",
    "[void]$x.GetElementsByTagName('text').Item(0).AppendChild($x.CreateTextNode($m))",
    "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('lightsout').Show([Windows.UI.Notifications.ToastNotification]::new($x))",
  ].join(";");
}

export const toast = (message: string, io: Io = realIo) => io.run("powershell.exe", ["-NoProfile", "-Command", toastCommand(message)]).then(() => {});

export async function ntfy(c: Extract<Channel, { kind: "ntfy" }>, message: string, link: string | undefined, io: Io = realIo, env = process.env) {
  const topic = need("ntfy", c.topicEnv, env);
  await send("ntfy", io, `${c.server.replace(/\/+$/, "")}/${topic}`, { body: message, headers: link ? { Click: link } : {} });
}

export async function telegram(c: Extract<Channel, { kind: "telegram" }>, message: string, io: Io = realIo, env = process.env) {
  const token = need("telegram", c.tokenEnv, env);
  const chat = need("telegram", c.chatEnv, env);
  await send("telegram", io, `https://api.telegram.org/bot${token}/sendMessage`, { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: message }) });
}

export async function webhook(c: Extract<Channel, { kind: "webhook" }>, message: string, io: Io = realIo, env = process.env) {
  await send("webhook", io, need("webhook", c.urlEnv, env), { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: message }) });
}

/** Send to every channel whose `on` has the state. Resolves to the reasons of the ones that failed. */
export async function ping(channels: Channel[], state: State, message: string, link?: string, io: Io = realIo, env = process.env): Promise<string[]> {
  const todo = channels.filter((c) => (c.on as string[]).includes(state));
  const results = await Promise.allSettled(
    todo.map((c) => {
      if (c.kind === "toast") return toast(message, io);
      if (c.kind === "ntfy") return ntfy(c, message, link, io, env);
      if (c.kind === "telegram") return telegram(c, message, io, env);
      return webhook(c, message, io, env);
    }),
  );
  return results.flatMap((r, i) => {
    if (r.status !== "rejected") return [];
    const m = String((r.reason as Error).message ?? r.reason);
    return [m.startsWith(`${todo[i].kind}:`) ? m : `${todo[i].kind}: ${m}`];
  });
}
