import { describe, expect, it } from "vitest";
import { tmpdir } from "node:os";
import { Target, stageSettings } from "./config.ts";

const base = { path: "/x", gate: ["true"] };
describe("stageSettings", () => {
  it("falls back to the Target's model and plugins", () => {
    const t = Target.parse(base);
    expect(stageSettings(t, "review")).toEqual({ model: t.model, plugins: [] });
  });
  it("lets a stage override model and plugins", () => {
    const t = Target.parse({ ...base, plugins: [tmpdir()], stages: { review: { model: "m2", plugins: [] }, build: { model: "m3" } } });
    expect(stageSettings(t, "review")).toEqual({ model: "m2", plugins: [] });
    expect(stageSettings(t, "build")).toEqual({ model: "m3", plugins: [tmpdir()] });
    expect(stageSettings(t, "seal").model).toBe(t.model);
  });
  it("rejects a missing plugin folder in a stage", () => {
    expect(() => Target.parse({ ...base, stages: { seal: { plugins: ["/nope/none"] } } })).toThrow();
  });
});
