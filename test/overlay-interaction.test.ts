import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

import { AutocompleteAboveEditor, AutocompleteMenuOverlayController } from "../src/autocomplete-above-editor.ts";
import { createHost } from "./support/fixtures.ts";

/**
 * The test host substitutes the terminal and the `ctx.ui` facade; everything below `custom()` is
 * the host's real overlay plumbing. These tests drive the controller directly because the race
 * needs two interactions in one synchronous turn, which no keystroke sequence produces.
 */
describe("autocomplete menu overlay interaction", () => {
  it("keeps an interaction open when the previous overlay completes later", async () => {
    const host = await createHost({ withExtension: false });
    try {
      const controller = new AutocompleteMenuOverlayController(
        host.getExtensionUiContext().ui as unknown as ExtensionUIContext,
      );
      host.setEditorComponent((tui, theme, keybindings) =>
        new AutocompleteAboveEditor(tui, theme, keybindings, controller),
      );
      await host.settle();

      controller.open();
      controller.close();
      controller.open();
      await Promise.resolve();

      expect(controller.isOpen()).toBe(true);
      expect(host.overlays).toHaveLength(1);

      controller.close();
      expect(controller.isOpen()).toBe(false);
      expect(host.overlays).toHaveLength(0);
    } finally {
      host.stop();
    }
  });
});
