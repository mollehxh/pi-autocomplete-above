import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installExtension } from "./install-extension.ts";
import { TestHost, type HostMode } from "./test-host.ts";

export const COMMAND_FIXTURES = [
  { name: "help", description: "Show help" },
  { name: "model", description: "Select the model" },
  { name: "clear", description: "Start a new session" },
  { name: "compact", description: "Compact the session" },
  { name: "quit", description: "Quit pi" },
];

export interface HostFixtureOptions {
  mode?: HostMode;
  rows?: number;
  columns?: number;
  transcriptLines?: number;
  autocompleteMaxVisible?: number;
  paddingX?: number;
  commandCount?: number;
  cwd?: string;
  withExtension?: boolean;
}

export async function createHost(options: HostFixtureOptions = {}): Promise<TestHost> {
  const commands = Array.from({ length: options.commandCount ?? COMMAND_FIXTURES.length }, (_, index) => {
    const fixture = COMMAND_FIXTURES[index];
    return fixture ?? { name: `command-${index + 1}`, description: `Command number ${index + 1}` };
  });
  const host = new TestHost({
    mode: options.mode ?? "regular",
    rows: options.rows ?? 30,
    columns: options.columns ?? 100,
    transcriptLines: options.transcriptLines ?? 24,
    autocompleteMaxVisible: options.autocompleteMaxVisible ?? 5,
    paddingX: options.paddingX ?? 0,
    cwd: options.cwd,
    commands,
  });
  host.start();
  if (options.withExtension !== false) {
    installExtension(host);
    host.tui.renderNow();
  }
  await host.settle();
  return host;
}

export async function openMenu(host: TestHost, text = "/"): Promise<void> {
  host.send(text);
  await host.settle();
}

/** Menu rows rendered by the native editor directly below the prompt. */
export function nativeMenuRows(host: TestHost, menuHeight: number): string[] {
  const { bottom } = host.promptBorders();
  return host.screenRows().slice(bottom + 1, bottom + 1 + menuHeight);
}

/** Menu rows rendered by the extension directly above the prompt. */
export function overlayMenuRows(host: TestHost, menuHeight: number): string[] {
  const { top } = host.promptBorders();
  return host.screenRows().slice(top - menuHeight, top);
}

/** Temporary directory with files that exercise readdir-based path completion. */
export function createFilesDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "autocomplete-above-path-"));
  writeFileSync(join(directory, "alpha.txt"), "alpha");
  writeFileSync(join(directory, "amber.txt"), "amber");
  writeFileSync(join(directory, "beta.txt"), "beta");
  mkdirSync(join(directory, "nested"));
  writeFileSync(join(directory, "nested", "inner.txt"), "inner");
  return directory;
}
