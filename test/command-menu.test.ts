import { describe, expect, it } from "vitest";

import { COMMAND_FIXTURES, createFilesDirectory, createHost, nativeMenuRows, openMenu, overlayMenuRows } from "./support/fixtures.ts";
import type { TestHost } from "./support/test-host.ts";

function commandNames(rows: string[]): string[] {
  return rows.map((row) => row.replace(/^[→ ]{2}/, "").split("  ")[0].trim());
}

describe("native baseline", () => {
  it("renders the native autocomplete menu below the prompt", async () => {
    const host = await createHost({ withExtension: false });
    try {
      await openMenu(host);
      const { top } = host.promptBorders();
      const rows = nativeMenuRows(host, COMMAND_FIXTURES.length);
      expect(rows[0]).toContain("help");
      expect(host.screenRows()[top - 1]).not.toContain("help");
      host.send("\u001b");
      await host.settle();
      expect(host.screenRows()).not.toContain(rows[0]);
    } finally {
      host.stop();
    }
  });
});

describe("autocomplete overlay", () => {
  it("shows command completions above the prompt without moving the prompt or transcript", async () => {
    const host = await createHost();
    try {
      const before = host.screenRows();
      const beforeBorders = host.promptBorders();

      await openMenu(host);

      const after = host.screenRows();
      const borders = host.promptBorders();
      expect(borders).toEqual(beforeBorders);
      expect(after.slice(0, borders.top - COMMAND_FIXTURES.length)).toEqual(
        before.slice(0, borders.top - COMMAND_FIXTURES.length),
      );

      expect(commandNames(overlayMenuRows(host, COMMAND_FIXTURES.length))).toEqual(
        COMMAND_FIXTURES.map((command) => command.name),
      );
      expect(after[borders.bottom + 1]).not.toContain("help");

      host.send("\u001b");
      await host.settle();
      const closed = host.screenRows();
      expect(host.promptBorders()).toEqual(beforeBorders);
      expect(closed.slice(0, borders.top)).toEqual(before.slice(0, beforeBorders.top));
      expect(closed[borders.top + 1].trim()).toBe("/");
    } finally {
      host.stop();
    }
  });

  it("keeps the native menu content, order, descriptions, and selection", async () => {
    const nativeHost = await createHost({ withExtension: false });
    const overlayHost = await createHost();
    try {
      await openMenu(nativeHost);
      await openMenu(overlayHost);

      const menuHeight = COMMAND_FIXTURES.length;
      const nativeRows = nativeMenuRows(nativeHost, menuHeight);
      expect(overlayMenuRows(overlayHost, menuHeight)).toEqual(nativeRows);

      for (let step = 0; step < 3; step++) {
        nativeHost.send("\u001b[B");
        overlayHost.send("\u001b[B");
        await nativeHost.settle();
        await overlayHost.settle();
        expect(overlayMenuRows(overlayHost, menuHeight)).toEqual(nativeMenuRows(nativeHost, menuHeight));
      }
      const selectedRow = overlayMenuRows(overlayHost, menuHeight)[3];
      expect(selectedRow.startsWith("→ ")).toBe(true);
    } finally {
      nativeHost.stop();
      overlayHost.stop();
    }
  });

  it("keeps the prompt fixed while the menu is filtered", async () => {
    const host = await createHost();
    try {
      await openMenu(host);
      const borders = host.promptBorders();

      host.send("m");
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      const filtered = overlayMenuRows(host, 2);
      expect(filtered.some((row) => row.includes("model"))).toBe(true);
      expect(host.screenRows()).not.toContain("→ quit");

      host.send("\u007f");
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      expect(commandNames(overlayMenuRows(host, COMMAND_FIXTURES.length))).toEqual(
        COMMAND_FIXTURES.map((command) => command.name),
      );
    } finally {
      host.stop();
    }
  });

  it("shows the configured number of visible items with a scroll indicator", async () => {
    const host = await createHost({ commandCount: 12, autocompleteMaxVisible: 5 });
    try {
      await openMenu(host);
      const borders = host.promptBorders();
      const menuRows = overlayMenuRows(host, 6);
      expect(commandNames(menuRows.slice(0, 5))).toEqual([
        "help",
        "model",
        "clear",
        "compact",
        "quit",
      ]);
      expect(menuRows[5].trim()).toBe("(1/12)");

      for (let step = 0; step < 6; step++) {
        host.send("\u001b[B");
      }
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      const scrolled = overlayMenuRows(host, 6);
      expect(scrolled[5].trim()).toBe("(7/12)");
      expect(scrolled[2].startsWith("→ ")).toBe(true);
    } finally {
      host.stop();
    }
  });

  it("accepts the highlighted completion with tab and restores the transcript", async () => {
    const host = await createHost();
    try {
      const before = host.screenRows();
      const beforeBorders = host.promptBorders();
      await openMenu(host);
      const overlapping = host.screenRows().slice(beforeBorders.top - 5, beforeBorders.top);
      expect(overlapping[0]).toContain("help");

      host.send("\t");
      await host.settle();

      expect(host.editor.getText()).toBe("/help ");
      const closed = host.screenRows();
      expect(closed.slice(0, beforeBorders.top)).toEqual(before.slice(0, beforeBorders.top));
      expect(clipPromptContent(closed, host)).toBe("/help");
    } finally {
      host.stop();
    }
  });


  it("aligns with the editor padding and stays above a multiline prompt", async () => {
    const cwd = createFilesDirectory();
    const host = await createHost({ paddingX: 1, transcriptLines: 20, cwd });
    try {
      host.editor.setText(["first line", "second line", ""].join("\n"));
      await host.settle();
      const borders = host.promptBorders();
      expect(borders.bottom - borders.top).toBe(4);

      host.send("a");
      host.send("	");
      await host.settle();

      expect(host.promptBorders()).toEqual(borders);
      const menuRow = host.screenRows()[borders.top - 2];
      expect(menuRow.startsWith(" ")).toBe(true);
      expect(menuRow.slice(1).startsWith(String.fromCharCode(0x2192) + " alpha.txt")).toBe(true);
    } finally {
      host.stop();
    }
  });

  it("re-anchors above the prompt after a terminal resize", async () => {
    const host = await createHost();
    try {
      await openMenu(host);
      expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");

      host.terminal.resize(80, 24);
      await host.settle();

      const borders = host.promptBorders();
      const menuRows = overlayMenuRows(host, COMMAND_FIXTURES.length);
      expect(menuRows[0]).toContain("help");
      expect(host.screenRows()[borders.bottom + 1]).not.toContain("help");
    } finally {
      host.stop();
    }
  });

  it("restores covered transcript rows when the menu is dismissed", async () => {
    const host = await createHost();
    try {
      const before = host.screenRows();
      await openMenu(host);
      const borders = host.promptBorders();
      expect(before.slice(borders.top - 5, borders.top).every((row) => row.includes("transcript-"))).toBe(true);
      expect(host.screenRows().slice(borders.top - 5, borders.top).every((row) => row.includes("transcript-"))).toBe(
        false,
      );

      host.send("\u001b");
      await host.settle();
      expect(host.screenRows().slice(borders.top - 5, borders.top)).toEqual(before.slice(borders.top - 5, borders.top));
    } finally {
      host.stop();
    }
  });
});

function clipPromptContent(rows: string[], host: TestHost): string {
  const { top } = host.promptBorders();
  return rows[top + 1].trim();
}
