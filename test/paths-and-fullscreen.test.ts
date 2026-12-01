import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { COMMAND_FIXTURES, createHost, nativeMenuRows, openMenu, overlayMenuRows } from "./support/fixtures.ts";

function createFilesDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "autocomplete-above-path-"));
  writeFileSync(join(directory, "alpha.txt"), "alpha\n");
  writeFileSync(join(directory, "amber.txt"), "amber\n");
  writeFileSync(join(directory, "beta.txt"), "beta\n");
  mkdirSync(join(directory, "nested"));
  writeFileSync(join(directory, "nested", "inner.txt"), "inner\n");
  return directory;
}

describe("path completions", () => {
  it("shows tab-triggered path completions above the prompt and applies the selection", async () => {
    const cwd = createFilesDirectory();
    const host = await createHost({ cwd });
    try {
      const borders = host.promptBorders();
      const transcript = host.screenRows().slice(0, borders.top);

      host.send("a");
      host.send("\t");
      await host.settle();

      expect(host.promptBorders()).toEqual(borders);
      const menuRows = overlayMenuRows(host, 2);
      expect(menuRows[0]).toContain("alpha.txt");
      expect(menuRows[1]).toContain("amber.txt");
      expect(host.screenRows().slice(0, borders.top - 2)).toEqual(transcript.slice(0, borders.top - 2));

      host.send("l");
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      expect(overlayMenuRows(host, 1)[0]).toContain("alpha.txt");

      host.send("\r");
      await host.settle();
      expect(host.editor.getText()).toBe("alpha.txt");
      expect(host.promptBorders()).toEqual(borders);
      const closed = host.screenRows();
      expect(closed.slice(0, borders.top)).toEqual(transcript);
      expect(closed[borders.top + 1].trim()).toBe("alpha.txt");
    } finally {
      host.stop();
    }
  });

  it("matches the native path menu", async () => {
    const cwd = createFilesDirectory();
    const nativeHost = await createHost({ cwd, withExtension: false });
    const overlayHost = await createHost({ cwd });
    try {
      for (const host of [nativeHost, overlayHost]) {
        host.send("a");
        host.send("\t");
        await host.settle();
      }
      const nativeRows = nativeMenuRows(nativeHost, 2);
      expect(nativeRows[0]).toContain("alpha.txt");
      expect(overlayMenuRows(overlayHost, 2)).toEqual(nativeRows);
    } finally {
      nativeHost.stop();
      overlayHost.stop();
    }
  });
});

describe("fullscreen autocomplete overlay", () => {
  it("places command completions above the prompt and accepts a mouse selection", async () => {
    const host = await createHost({ mode: "fullscreen" });
    try {
      const beforeBorders = host.promptBorders();
      const before = host.screenRows();

      await openMenu(host);

      const borders = host.promptBorders();
      expect(borders).toEqual(beforeBorders);
      expect(host.screenRows().slice(0, borders.top - COMMAND_FIXTURES.length)).toEqual(
        before.slice(0, borders.top - COMMAND_FIXTURES.length),
      );
      const menuRows = overlayMenuRows(host, COMMAND_FIXTURES.length);
      expect(menuRows[0]).toContain("help");
      expect(menuRows[2]).toContain("clear");

      const menuTop = borders.top - COMMAND_FIXTURES.length;
      const x = 8;
      const y = menuTop + 2 + 1;
      host.send(`\u001b[<0;${x};${y}M`);
      host.send(`\u001b[<0;${x};${y}m`);
      await host.settle();

      expect(host.editor.getText()).toBe("/clear ");
      expect(host.promptBorders()).toEqual(beforeBorders);
      expect(host.screenRows()[borders.top - 1]).not.toContain("help");
    } finally {
      host.stop();
    }
  });
});
