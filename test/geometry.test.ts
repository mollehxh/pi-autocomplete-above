import { describe, expect, it } from "vitest";

import { createHost, openMenu } from "./support/fixtures.ts";

/**
 * Provisional behavior while the operator decides the geometry policy for menus taller than the
 * space above the prompt. The extension currently leaves the unmodified native menu in flow
 * (below the prompt) instead of inventing a clipping or height policy.
 */
describe("geometry too small for the overlay (provisional)", () => {
  it("leaves the unmodified native menu in flow when it cannot fit above the prompt", async () => {
    const host = await createHost({
      rows: 30,
      transcriptLines: 2,
      commandCount: 20,
      autocompleteMaxVisible: 20,
    });
    try {
      const borders = host.promptBorders();
      await openMenu(host);

      const opened = host.screenRows();
      expect(host.promptBorders()).toEqual(borders);
      expect(opened[borders.bottom + 1]).toContain("help");
      expect(host.overlays).toHaveLength(1);
      expect(host.overlays[0].handle.getBounds()).toBeUndefined();
    } finally {
      host.stop();
    }
  });
});
