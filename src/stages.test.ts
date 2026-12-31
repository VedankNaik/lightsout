import { describe, expect, it } from "vitest";
import { markWrong, timedStage, type TaskRecord } from "./task.ts";

const rec = (o: Partial<TaskRecord> = {}) => ({ costUsd: 0, state: "build", history: [], ...o }) as TaskRecord;

describe("timedStage", () => {
  it("books cost and time, taking nested stages out of the outer one", () => {
    const r = rec();
    let t = 0;
    const now = () => t;
    timedStage(r, "fresh", () => {
      r.costUsd += 1; t += 10_000;
      timedStage(r, "reviews", () => { r.costUsd += 2; t += 5_000; }, now);
    }, now);
    expect(r.stages).toEqual({ reviews: { costUsd: 2, seconds: 5 }, fresh: { costUsd: 1, seconds: 10 } });
  });
  it("adds up repeated stages", () => {
    const r = rec();
    timedStage(r, "repair", () => { r.costUsd += 1; });
    timedStage(r, "repair", () => { r.costUsd += 1; });
    expect(r.stages!.repair!.costUsd).toBe(2);
  });
});

describe("markWrong", () => {
  it("marks stopped or held, refuses others", () => {
    const a = rec({ state: "stopped" });
    markWrong(a);
    expect(a.markedWrong).toBeDefined();
    expect(() => markWrong(rec({ state: "done" }))).toThrow();
    markWrong(rec({ state: "done", mergeHeld: "x" }));
  });
});
