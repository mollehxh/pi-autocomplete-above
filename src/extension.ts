import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import {
  AutocompleteAboveEditor,
  AutocompleteMenuOverlayController,
} from "./autocomplete-above-editor.ts";

type EditorFactory = NonNullable<Parameters<ExtensionContext["ui"]["setEditorComponent"]>[0]>;

export default function autocompleteAbove(pi: ExtensionAPI): void {
  const controllers = new Set<AutocompleteMenuOverlayController>();

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    // Another extension already replaced the editor: keep its native autocomplete untouched.
    if (ctx.ui.getEditorComponent()) return;

    const factory: EditorFactory = (tui, theme, keybindings) => {
      const controller = new AutocompleteMenuOverlayController(ctx.ui);
      controllers.add(controller);
      return new AutocompleteAboveEditor(tui, theme, keybindings, controller);
    };
    ctx.ui.setEditorComponent(factory);
  });

  pi.on("session_shutdown", () => {
    for (const controller of controllers) controller.dispose();
    controllers.clear();
  });
}
