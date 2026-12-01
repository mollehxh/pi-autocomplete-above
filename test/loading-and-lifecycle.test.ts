import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CustomEditor, discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";
import { Text, type Component } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";

import { installExtension } from "./support/install-extension.ts";
import { COMMAND_FIXTURES, createHost, nativeMenuRows, openMenu, overlayMenuRows } from "./support/fixtures.ts";
import type { TestHost } from "./support/test-host.ts";

const repositoryRoot = process.cwd();

describe("package loading", () => {
  it("loads through Pi's extension loader without errors", async () => {
    const agentDir = mkdtempSync(join(tmpdir(), "pi-autocomplete-above-agent-"));
    const loaded = await discoverAndLoadExtensions([repositoryRoot], repositoryRoot, agentDir);
    expect(loaded.errors).toEqual([]);
    expect(loaded.extensions).toHaveLength(1);
    const extension = loaded.extensions[0];
    expect(extension.resolvedPath.replaceAll("\\", "/")).toContain("src/extension.ts");
    expect(extension.handlers.has("session_start")).toBe(true);
    expect(extension.handlers.has("session_shutdown")).toBe(true);
  });

  it("installs the overlay editor from the extension Pi loaded", async () => {
    const agentDir = mkdtempSync(join(tmpdir(), "pi-autocomplete-above-agent-"));
    const loaded = await discoverAndLoadExtensions([repositoryRoot], repositoryRoot, agentDir);
    const host = await createHost({ withExtension: false });
    try {
      const sessionStart = loaded.extensions[0].handlers.get("session_start")?.[0];
      expect(sessionStart).toBeDefined();
      sessionStart?.({ type: "session_start" }, host.getExtensionUiContext() as never);
      await host.settle();

      await openMenu(host);
      const { top } = host.promptBorders();
      expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");
      expect(host.screenRows()[top - 1]).not.toContain("help");
    } finally {
      host.stop();
    }
  });
});

describe("lifecycle", () => {
  it("re-installs a single overlay after a reload resets extension UI", async () => {
    const host = await createHost({ withExtension: false });
    try {
      installExtension(host);
      await host.settle();
      await openMenu(host);
      expect(host.overlays).toHaveLength(1);

      host.resetExtensionUi();
      host.editor.setText("");
      await host.settle();
      expect(host.overlays).toHaveLength(0);

      installExtension(host);
      await host.settle();
      await openMenu(host);
      expect(host.overlays).toHaveLength(1);
      expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");
    } finally {
      host.stop();
    }
  });

  it("releases its overlay on session shutdown", async () => {
    const host = await createHost({ withExtension: false });
    try {
      const installed = installExtension(host);
      await host.settle();
      await openMenu(host);
      expect(host.overlays).toHaveLength(1);

      installed.emit("session_shutdown");
      await host.settle();
      expect(host.overlays).toHaveLength(0);
    } finally {
      host.stop();
    }
  });

  it("closes the overlay when the host replaces the editor", async () => {
    const host = await createHost({ mode: "fullscreen" });
    try {
      await openMenu(host);
      expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");

      host.setEditorComponent(undefined);
      host.editor.setText("new editor input");
      await host.settle();

      expect(host.screenText()).not.toContain("Show help");
      expect(host.overlays).toHaveLength(0);
      expect(host.screenText()).toContain("new editor input");

      host.editor.setText("");
      installExtension(host);
      await host.settle();
      await openMenu(host);
      expect(host.overlays).toHaveLength(1);
      expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");
    } finally {
      host.stop();
    }
  });

  it.each(["regular", "fullscreen"] as const)(
    "resumes the overlay when a temporary editor-slot dialog closes with the menu open in %s mode",
    async (mode) => {
      const host = await createHost({ mode });
      try {
        await openMenu(host);
        const borders = host.promptBorders();
        expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");

        const dialog = new Text("dialog content", 0, 0);
        host.showEditorSlotDialog(dialog);
        await host.settle();
        expect(host.screenText()).toContain("dialog content");
        expect(host.screenText()).not.toContain("Show help");
        expect(host.overlays).toHaveLength(0);

        // The very first frame after the editor returns places the menu above the prompt again.
        host.dismissEditorSlotDialog(dialog);
        await host.renderFrame();
        expect(host.promptBorders()).toEqual(borders);
        expect(host.editor.getText()).toBe("/");
        expect(host.overlays).toHaveLength(1);
        expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");
        expect(host.screenRows()[borders.bottom + 1]).not.toContain("help");

        await host.settle();
        expect(host.promptBorders()).toEqual(borders);
        expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");
      } finally {
        host.stop();
      }
    },
  );

  it("keeps another extension's editor and native menu untouched", async () => {
    const host = await createHost({ withExtension: false });
    try {
      const thirdPartyEditor = (tui: never, theme: never, keybindings: never) =>
        new CustomEditor(tui, theme, keybindings, {});
      host.setEditorComponent(thirdPartyEditor as never);
      await host.settle();
      installExtension(host);
      await host.settle();

      expect(host.editorFactory).toBe(thirdPartyEditor);
      await openMenu(host);
      const { bottom } = host.promptBorders();
      expect(host.screenRows()[bottom + 1]).toContain("help");
    } finally {
      host.stop();
    }
  });

  it("falls back to native autocomplete when a replacing editor wraps the overlay editor", async () => {
    const host = await createHost();
    try {
      await openMenu(host);
      expect(host.overlays).toHaveLength(1);
      const overlayFactory = host.editorFactory;
      expect(overlayFactory).toBeDefined();

      // Zentui-style wrapper: a foreign editor delegates rendering and input to the editor it
      // replaced, so the original editor keeps rendering but is no longer the editor slot owner.
      host.setEditorComponent(((tui: never, theme: never, keybindings: never) =>
        new DelegatingEditor(overlayFactory!(tui, theme, keybindings) as unknown as Component)) as never);
      await host.settle();

      expect(host.overlays).toHaveLength(0);
      expect(host.editor.getText()).toBe("/");

      // The wrapped editor keeps native suggestions below the prompt instead of a partial overlay.
      host.send("h");
      await host.settle();
      const { top } = host.promptBorders();
      expect(host.screenRows()[top - 1]).not.toContain("help");
      expect(nativeMenuRows(host, 1)[0]).toContain("help");

      host.send("\t");
      await host.settle();
      expect(host.editor.getText()).toBe("/help ");
      expect(host.overlays).toHaveLength(0);
    } finally {
      host.stop();
    }
  });

  it("releases every overlay across repeated reloads, menu opens, and shutdown", async () => {
    const host = await createHost({ withExtension: false });
    try {
      let installed: ReturnType<typeof installExtension> | undefined;
      for (let cycle = 0; cycle < 3; cycle++) {
        installed = installExtension(host);
        await host.settle();
        // Session changes can re-emit session_start without replacing the editor.
        installed.emit("session_start");
        await host.settle();
        expect(host.overlays).toHaveLength(0);
        await openMenu(host);
        expect(host.overlays).toHaveLength(1);
        expect(overlayMenuRows(host, COMMAND_FIXTURES.length)[0]).toContain("help");

        host.resetExtensionUi();
        host.editor.setText("");
        await host.settle();
        expect(host.overlays).toHaveLength(0);
        expect(host.screenText()).not.toContain("Show help");
      }

      installed?.emit("session_shutdown");
      await host.settle();
      expect(host.overlays).toHaveLength(0);
    } finally {
      host.stop();
    }
  });
});

/** Delegates to another editor the way a predecessor-preserving third-party wrapper does. */
class DelegatingEditor implements Component {
  constructor(private readonly base: Component) {}

  handleInput(data: string): void {
    (this.base as Component & { handleInput?: (data: string) => void }).handleInput?.(data);
  }

  render(width: number): readonly string[] {
    return this.base.render(width);
  }

  invalidate(): void {
    this.base.invalidate?.();
  }

  getText(): string {
    return (this.base as Component & { getText(): string }).getText();
  }

  setText(text: string): void {
    (this.base as Component & { setText(text: string): void }).setText(text);
  }

  setAutocompleteProvider(provider: never): void {
    const base = this.base as Component & { setAutocompleteProvider(provider: never): void };
    base.setAutocompleteProvider(provider);
  }

  setAutocompleteMaxVisible(maxVisible: number): void {
    const base = this.base as Component & { setAutocompleteMaxVisible(maxVisible: number): void };
    base.setAutocompleteMaxVisible(maxVisible);
  }

  setPaddingX(padding: number): void {
    (this.base as Component & { setPaddingX(padding: number): void }).setPaddingX(padding);
  }
}
