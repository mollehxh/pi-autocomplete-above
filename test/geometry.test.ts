import { describe, expect, it } from "vitest";

import { createHost, openMenu } from "./support/fixtures.ts";
import type { TestHost } from "./support/test-host.ts";

/** Rows the overlay menu occupies directly above the prompt. */
function menuRowsAbovePrompt(host: TestHost, height: number): string[] {
  const { top } = host.promptBorders();
  return host.screenRows().slice(top - height, top);
}

describe("menu height above the prompt", () => {
  it("constrains a menu taller than the space above the prompt and scrolls instead of dropping below it", async () => {
    // 8 transcript rows + prompt + footer in 10 rows leaves 6 rows above the prompt.
    const host = await createHost({ rows: 10, transcriptLines: 8, commandCount: 20, autocompleteMaxVisible: 20 });
    try {
      const borders = host.promptBorders();
      await openMenu(host);

      expect(host.promptBorders()).toEqual(borders);
      const menuRows = menuRowsAbovePrompt(host, 6);
      expect(menuRows.slice(0, 5).map((row) => row.replace(/^[→ ]{2}/, "").split("  ")[0].trim())).toEqual([
        "help",
        "model",
        "clear",
        "compact",
        "quit",
      ]);
      expect(menuRows[5].trim()).toBe("(1/20)");
      expect(host.screenRows()[borders.bottom + 1]).not.toContain("help");
    } finally {
      host.stop();
    }
  });

  it("keeps the selected suggestion visible while scrolling past the first visible page", async () => {
    const host = await createHost({ rows: 10, transcriptLines: 8, commandCount: 20, autocompleteMaxVisible: 20 });
    try {
      await openMenu(host);
      const borders = host.promptBorders();
      for (let step = 0; step < 9; step++) {
        host.send("\u001b[B");
      }
      await host.settle();

      expect(host.promptBorders()).toEqual(borders);
      const menuRows = menuRowsAbovePrompt(host, 6);
      expect(menuRows[5].trim()).toBe("(10/20)");
      expect(menuRows.some((row) => row.startsWith("→ ") && row.includes("command-10"))).toBe(true);
      expect(host.screenRows()[borders.bottom + 1]).not.toContain("command-10");
    } finally {
      host.stop();
    }
  });

  it("keeps the configured visible-item maximum when it fits above the prompt", async () => {
    // 8 rows above the prompt fit the preferred 5 items plus a scroll indicator.
    const host = await createHost({ rows: 12, transcriptLines: 8, commandCount: 20, autocompleteMaxVisible: 5 });
    try {
      const before = host.screenRows();
      const borders = host.promptBorders();
      await openMenu(host);

      expect(host.promptBorders()).toEqual(borders);
      const rows = host.screenRows();
      expect(rows.slice(0, borders.top - 6)).toEqual(before.slice(0, borders.top - 6));
      expect(rows[borders.top - 7]).toContain("transcript-02");
      expect(menuRowsAbovePrompt(host, 6)[5].trim()).toBe("(1/20)");
    } finally {
      host.stop();
    }
  });

  it("restores the preferred visible height after the terminal shrinks and grows again", async () => {
    const host = await createHost({ rows: 12, transcriptLines: 8, commandCount: 20, autocompleteMaxVisible: 5 });
    try {
      await openMenu(host);
      const largeBorders = host.promptBorders();
      expect(menuRowsAbovePrompt(host, 6)[5].trim()).toBe("(1/20)");

      // Shrinking to 8 rows leaves 4 rows above the prompt: 3 items plus the indicator.
      host.resize(100, 8);
      await host.settle();
      const smallBorders = host.promptBorders();
      const smallMenu = menuRowsAbovePrompt(host, 4);
      expect(smallMenu[3].trim()).toBe("(1/20)");
      expect(smallMenu[0]).toContain("help");
      expect(host.screenRows()[smallBorders.bottom + 1]).not.toContain("help");

      host.resize(100, 12);
      await host.settle();
      expect(host.promptBorders()).toEqual(largeBorders);
      const restoredMenu = menuRowsAbovePrompt(host, 6);
      expect(restoredMenu[0]).toContain("help");
      expect(restoredMenu[5].trim()).toBe("(1/20)");
    } finally {
      host.stop();
    }
  });

  it("shows only the selected suggestion when one row is available and keeps native navigation working", async () => {
    // 1 transcript row + prompt + footer in 5 rows leaves exactly 1 row above the prompt.
    const host = await createHost({ rows: 5, transcriptLines: 1, commandCount: 20, autocompleteMaxVisible: 20 });
    try {
      const borders = host.promptBorders();
      await openMenu(host);

      expect(host.promptBorders()).toEqual(borders);
      const selected = menuRowsAbovePrompt(host, 1)[0];
      expect(selected.startsWith("→ ")).toBe(true);
      expect(selected).toContain("help");
      expect(selected).not.toContain("(1/20)");

      for (let step = 0; step < 3; step++) {
        host.send("\u001b[B");
      }
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      expect(menuRowsAbovePrompt(host, 1)[0]).toMatch(/^→ .*compact/);

      host.send("\u001b[A");
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      expect(menuRowsAbovePrompt(host, 1)[0]).toMatch(/^→ .*clear/);
      expect(host.screenRows()[borders.bottom + 1]).not.toContain("clear");
    } finally {
      host.stop();
    }
  });

  it("restores a normal scrolling menu from a single row when the terminal grows", async () => {
    const host = await createHost({ rows: 5, transcriptLines: 8, commandCount: 20, autocompleteMaxVisible: 20 });
    try {
      await openMenu(host);
      const singleBorders = host.promptBorders();
      expect(menuRowsAbovePrompt(host, 1)[0]).toMatch(/^→ .*help/);

      // Growing to 9 rows reveals 5 rows above the prompt: 4 items plus the indicator.
      host.resize(100, 9);
      await host.settle();
      const grownBorders = host.promptBorders();
      const grownMenu = menuRowsAbovePrompt(host, 5);
      expect(grownMenu.slice(0, 4).map((row) => row.replace(/^[→ ]{2}/, "").split("  ")[0].trim())).toEqual([
        "help",
        "model",
        "clear",
        "compact",
      ]);
      expect(grownMenu[4].trim()).toBe("(1/20)");
      expect(host.screenRows()[grownBorders.bottom + 1]).not.toContain("help");

      host.resize(100, 5);
      await host.settle();
      expect(host.promptBorders()).toEqual(singleBorders);
      expect(menuRowsAbovePrompt(host, 1)[0]).toMatch(/^→ .*help/);
    } finally {
      host.stop();
    }
  });

  it("hides the menu without shifting the prompt when no rows are available and restores it as space grows", async () => {
    // 8 transcript rows overflow 4 terminal rows, so the prompt's top border is at row 0.
    const host = await createHost({ rows: 4, transcriptLines: 8, commandCount: 20, autocompleteMaxVisible: 20 });
    try {
      const hiddenBorders = host.promptBorders();
      await openMenu(host);

      expect(host.promptBorders()).toEqual(hiddenBorders);
      expect(host.screenRows().some((row) => row.includes("Show help"))).toBe(false);
      expect(host.screenRows()[hiddenBorders.bottom + 1].trim()).toBe("footer");

      // Growing to 6 rows reveals 2 rows above the prompt: selected item plus the indicator.
      host.resize(100, 6);
      await host.settle();
      const twoRowBorders = host.promptBorders();
      const twoRowMenu = menuRowsAbovePrompt(host, 2);
      expect(twoRowMenu[0]).toMatch(/^→ .*help/);
      expect(twoRowMenu[1].trim()).toBe("(1/20)");
      expect(host.screenRows()[twoRowBorders.bottom + 1]).not.toContain("help");

      // Growing to 10 rows reveals 6 rows above the prompt: 5 items plus the indicator.
      host.resize(100, 10);
      await host.settle();
      const restoredBorders = host.promptBorders();
      const restoredMenu = menuRowsAbovePrompt(host, 6);
      expect(restoredMenu[0]).toContain("help");
      expect(restoredMenu[5].trim()).toBe("(1/20)");
      expect(host.screenRows()[restoredBorders.bottom + 1]).not.toContain("help");
    } finally {
      host.stop();
    }
  });
});

describe("fullscreen menu height above the prompt", () => {
  it("constrains a tall menu to the space above the prompt", async () => {
    const host = await createHost({
      mode: "fullscreen",
      rows: 8,
      transcriptLines: 8,
      commandCount: 20,
      autocompleteMaxVisible: 20,
    });
    try {
      const borders = host.promptBorders();
      await openMenu(host);

      expect(host.promptBorders()).toEqual(borders);
      const menuRows = menuRowsAbovePrompt(host, 4);
      expect(menuRows.slice(0, 3).map((row) => row.replace(/^[→ ]{2}/, "").split("  ")[0].trim())).toEqual([
        "help",
        "model",
        "clear",
      ]);
      expect(menuRows[3].trim()).toBe("(1/20)");
      expect(host.screenRows()[borders.bottom + 1]).not.toContain("help");
    } finally {
      host.stop();
    }
  });

  it("shows only the selected suggestion when one row is available and keeps navigation working", async () => {
    const host = await createHost({
      mode: "fullscreen",
      rows: 5,
      transcriptLines: 8,
      commandCount: 20,
      autocompleteMaxVisible: 20,
    });
    try {
      const borders = host.promptBorders();
      await openMenu(host);

      expect(host.promptBorders()).toEqual(borders);
      const selected = menuRowsAbovePrompt(host, 1)[0];
      expect(selected.startsWith("→ ")).toBe(true);
      expect(selected).toContain("help");
      expect(selected).not.toContain("(1/20)");

      for (let step = 0; step < 3; step++) {
        host.send("\u001b[B");
      }
      await host.settle();
      expect(host.promptBorders()).toEqual(borders);
      expect(menuRowsAbovePrompt(host, 1)[0]).toMatch(/^→ .*compact/);
      expect(host.screenRows()[borders.bottom + 1]).not.toContain("compact");
    } finally {
      host.stop();
    }
  });
});
