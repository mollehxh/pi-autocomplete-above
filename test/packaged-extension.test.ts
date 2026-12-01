import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

import { COMMAND_FIXTURES, createHost, openMenu, overlayMenuRows } from "./support/fixtures.ts";

const repositoryRoot = process.cwd();

interface PackedPackage {
  /** Directory holding the unpacked `npm pack` result. */
  root: string;
  /** Paths inside the tarball, sorted. */
  files: string[];
}

/**
 * npm exports its configuration to lifecycle scripts, so an outer `--dry-run`
 * would otherwise reach this nested pack and leave no archive to unpack.
 * npm reads these variables case-insensitively, so match every spelling.
 */
function packChildEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (key.toLowerCase() === "npm_config_dry_run") {
      delete environment[key];
    }
  }
  return environment;
}

/** Pack this repository exactly as npm would publish it, then unpack the archive. */
function packRepository(): PackedPackage {
  const workDir = mkdtempSync(join(tmpdir(), "pi-autocomplete-above-pack-"));
  const npmCli = process.env.npm_execpath;
  const command = npmCli === undefined ? "npm" : process.execPath;
  const args = [
    ...(npmCli === undefined ? [] : [npmCli]),
    "pack",
    "--json",
    "--dry-run=false",
    "--pack-destination",
    workDir,
  ];
  const packJson = execFileSync(command, args, {
    cwd: repositoryRoot,
    encoding: "utf8",
    env: packChildEnvironment(),
    shell: npmCli === undefined,
  });
  const [packed] = JSON.parse(packJson) as [{ filename: string; files: { path: string }[] }];
  execFileSync("tar", ["-xzf", packed.filename], { cwd: workDir });
  return { root: join(workDir, "package"), files: packed.files.map((file) => file.path).sort() };
}

const packed = packRepository();

describe("package artifact", () => {
  it("ships only the runtime files, readme, and MIT license", () => {
    expect(packed.files).toEqual([
      "LICENSE",
      "README.md",
      "package.json",
      "src/autocomplete-above-editor.ts",
      "src/extension.ts",
      "src/prompt-geometry.ts",
    ]);
  });

  it("packs a real archive when npm's dry-run configuration is inherited", () => {
    const inherited = "npm_config_dry_run";
    const previous = process.env[inherited];
    process.env[inherited] = "true";
    try {
      const fromDryRun = packRepository();
      expect(existsSync(join(fromDryRun.root, "package.json"))).toBe(true);
    } finally {
      if (previous === undefined) {
        delete process.env[inherited];
      } else {
        process.env[inherited] = previous;
      }
    }
  });

  it("declares the host packages as peers and ships no runtime dependencies", () => {
    const manifest = JSON.parse(readFileSync(join(packed.root, "package.json"), "utf8")) as {
      pi?: unknown;
      peerDependencies?: unknown;
      dependencies?: unknown;
      license?: string;
    };
    expect(manifest.license).toBe("MIT");
    expect(readFileSync(join(packed.root, "LICENSE"), "utf8")).toContain("MIT License");
    expect(manifest.pi).toEqual({ extensions: ["./src/extension.ts"] });
    expect(manifest.peerDependencies).toEqual({
      "@earendil-works/pi-coding-agent": "*",
      "@earendil-works/pi-tui": "*",
    });
    expect(manifest.dependencies).toBeUndefined();
  });
});

describe("packaged extension", () => {
  it.each(["regular", "fullscreen"] as const)(
    "loads the unpacked archive through Pi's loader and shows the menu above the prompt in %s mode",
    async (mode) => {
      const agentDir = mkdtempSync(join(tmpdir(), "pi-autocomplete-above-agent-"));
      const loaded = await discoverAndLoadExtensions([packed.root], packed.root, agentDir);
      expect(loaded.errors).toEqual([]);
      expect(loaded.extensions).toHaveLength(1);

      const host = await createHost({ withExtension: false, mode });
      try {
        const beforeBorders = host.promptBorders();
        const sessionStart = loaded.extensions[0].handlers.get("session_start")?.[0];
        expect(sessionStart).toBeDefined();
        sessionStart?.({ type: "session_start" }, host.getExtensionUiContext() as never);
        await host.settle();

        await openMenu(host);

        const borders = host.promptBorders();
        expect(borders).toEqual(beforeBorders);
        expect(host.overlays).toHaveLength(1);
        expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");
        expect(host.screenRows()[borders.bottom + 1]).not.toContain("help");
      } finally {
        host.stop();
      }
    },
  );
});
