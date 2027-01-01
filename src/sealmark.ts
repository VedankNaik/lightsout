import { randomUUID } from "node:crypto";

/**
 * A tripwire, not a boundary (ADR 0008): the sealed files kept in the run folder carry a unique marker line.
 * The copies lightsout puts in the worktree have it stripped, so a normal build never sees it.
 * A marker in an agent's tool calls, output or commits means it opened the stored files.
 */
const TAIL = /\n<lightsout-sealed-marker:[0-9a-f-]{36}>\n$/;

export const newSealMarker = (): string => `lightsout-sealed-marker:${randomUUID()}`;

/** The file's bytes as stored in the run folder: the content plus the marker line. */
export const withSealMarker = (content: Buffer, marker: string): Buffer => Buffer.concat([content, Buffer.from(`\n<${marker}>\n`)]);

/** The original content of a stored sealed file; a file without a marker (older runs, bench replays) comes back as is. */
export function stripSealMarker(stored: Buffer): Buffer {
  const text = stored.toString("latin1");
  const m = TAIL.exec(text);
  return m ? stored.subarray(0, m.index) : stored;
}
