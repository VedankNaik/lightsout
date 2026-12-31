import type { Target } from "./config.ts";

/** The Target's own commands, as a prompt section. Nothing here assumes a package manager, language or test tool. */
export function commandsSection(target: Pick<Target, "setup" | "gate"> & { sealed?: { run: string } }, checkout: "build" | "review"): string {
  const list = (title: string, cmds: string[]) => {
    const real = cmds.map(c => c.trim()).filter(Boolean);
    return real.length ? `${title}\n${real.map(c => `- \`${c}\``).join("\n")}\n` : "";
  };
  const where = checkout === "review"
    ? "Setup has already run in this checkout, and so have the Gate and the sealed tests. The dependencies are installed."
    : "Setup is run in this checkout for you; the dependencies are installed.";
  return `## How to run things

${where} Run the Target's tools the way these commands do:

${list("Setup:", target.setup)}${list("Gate:", target.gate)}${list("Sealed tests (run command):", target.sealed ? [target.sealed.run] : [])}
Guessing how to start a tool (for example a bare \`npx <tool>\`) can fail even though everything is installed. A tool failing to start is not evidence that dependencies are missing: do not conclude that, and do not skip running tests or type checks because of it. Use the commands above, or the way they invoke the tool.
`;
}
