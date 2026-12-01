import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CustomEditor, discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";

import { installExtension } from "./support/install-extension.ts";
import { COMMAND_FIXTURES, createHost, openMenu, overlayMenuRows } from "./support/fixtures.ts";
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
});
