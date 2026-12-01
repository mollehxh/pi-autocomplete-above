import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vitest";

const repositoryRoot = process.cwd();

describe("preview command", () => {
  it("starts the project-local Pi CLI with this checkout's extension and reports no load errors", () => {
    const npmCli = process.env.npm_execpath;
    const command = npmCli === undefined ? "npm" : process.execPath;
    const args = [...(npmCli === undefined ? [] : [npmCli]), "run", "--silent", "preview", "--", "--help"];
    const preview = spawnSync(command, args, {
      cwd: repositoryRoot,
      encoding: "utf8",
      shell: npmCli === undefined,
      timeout: 60_000,
    });

    expect(preview.stderr).not.toContain("Failed to load extension");
    expect(preview.stdout).toContain("Usage:");
    expect(preview.status).toBe(0);
  });
});
