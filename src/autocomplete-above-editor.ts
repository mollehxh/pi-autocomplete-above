import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { ExtensionContext, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type {
  AutocompleteProvider,
  Component,
  EditorTheme,
  OverlayHandle,
  OverlayOptions,
  SelectList,
  TUI,
  TuiMouseEvent,
  TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { visibleWidth } from "@earendil-works/pi-tui";

import { fitAutocompleteHeight, measurePromptGeometry, type PromptGeometry } from "./prompt-geometry.ts";

type EditorFactory = NonNullable<Parameters<ExtensionContext["ui"]["setEditorComponent"]>[0]>;
type EditorFactoryArguments = Parameters<EditorFactory>;
type EditorKeybindings = EditorFactoryArguments[2];

/**
 * Pi's `Editor` and `SelectList` keep these fields private in their type declarations but expose
 * them at runtime. The overlay needs the live native `SelectList` to preserve selection, scrolling,
 * and layout, and to constrain its visible height to the space above the prompt.
 */
interface NativeEditorState {
  autocompleteList?: SelectList;
  renderedAutocompleteHeight: number;
}

/** Runtime view of the private `SelectList` fields the overlay constrains. */
interface NativeSelectListState {
  filteredItems: readonly unknown[];
  maxVisible: number;
  render(width: number): string[];
}

interface FrameGeometry {
  geometry: PromptGeometry | undefined;
  menuHeight: number;
  fitsAbovePrompt: boolean;
}

/** One open autocomplete menu interaction, from `open()` until the host reports its completion. */
interface MenuInteraction {
  done: ((result: undefined) => void) | undefined;
}

/** One open autocomplete menu, rendered above the prompt instead of below it. */
class AutocompleteMenuOverlay implements Component {
  constructor(
    private readonly editor: AutocompleteAboveEditor,
    private readonly controller: AutocompleteMenuOverlayController,
  ) {}

  render(width: number): string[] {
    // The host keeps an extension overlay until the interaction ends, but a replaced editor stops
    // rendering, so nothing else would ever close this menu. This overlay is still rendered every
    // frame and is the last place that can notice its editor is gone.
    if (!this.editor.isMountedInRenderer()) {
      this.controller.close();
      return [];
    }
    return this.editor.renderMenuLines(width);
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    return this.editor.handleMenuMouse(event);
  }

  invalidate(): void {}
}

/** True while `target` is `root` or below it, matching the renderer's own notion of a mounted component. */
function containsComponent(root: Component, target: Component): boolean {
  if (root === target) return true;
  const children = (root as { children?: Component[] }).children;
  return Array.isArray(children) && children.some((child) => containsComponent(child, target));
}

/**
 * Owns the overlay for one autocomplete menu interaction. The host keeps extension overlays
 * registered until `done()`; opening one per interaction keeps mode switching and cleanup intact.
 */
export class AutocompleteMenuOverlayController {
  private editor: AutocompleteAboveEditor | undefined;
  private interaction: MenuInteraction | undefined;
  private disposed = false;

  constructor(private readonly ui: ExtensionUIContext) {}

  attach(editor: AutocompleteAboveEditor): void {
    this.editor = editor;
  }

  isOpen(): boolean {
    return this.interaction?.done !== undefined;
  }

  open(): void {
    const editor = this.editor;
    if (this.disposed || this.interaction || !editor) return;
    // Completion is async, so it has to be scoped to this interaction: a resolved promise from an
    // earlier menu must never clear the `done` callback of the menu that replaced it.
    const interaction: MenuInteraction = { done: undefined };
    this.interaction = interaction;
    // Getters keep placement dynamic: Pi resolves `overlayOptions` once per overlay and reads
    // these properties on every frame while the menu stays open.
    const overlayOptions: OverlayOptions = {
      nonCapturing: true,
      visible: () => editor.isMenuOverlayVisible(),
      get width() {
        return editor.menuOverlayWidth();
      },
      get row() {
        return editor.menuOverlayRow();
      },
      get col() {
        return editor.menuOverlayColumn();
      },
    };
    const opened = this.ui.custom<undefined>(
      (_tui, _theme, _keybindings, done) => {
        interaction.done = done;
        return new AutocompleteMenuOverlay(editor, this);
      },
      {
        overlay: true,
        overlayOptions,
        onHandle: (handle: OverlayHandle) => {
          if (!interaction.done) handle.hide();
        },
      },
    );
    const release = (): void => {
      if (this.interaction === interaction) this.interaction = undefined;
    };
    void opened.then(release, release);
  }

  close(): void {
    const interaction = this.interaction;
    if (!interaction) return;
    this.interaction = undefined;
    const done = interaction.done;
    interaction.done = undefined;
    done?.(undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.close();
  }
}

export class AutocompleteAboveEditor extends CustomEditor {
  private frame: FrameGeometry | undefined;

  constructor(
    tui: TUI,
    theme: EditorTheme,
    keybindings: EditorKeybindings,
    private readonly controller: AutocompleteMenuOverlayController,
  ) {
    // Match Pi's default editor, which renders the working spinner in its top border.
    super(tui, theme, keybindings as never, { embedWorkingStatus: true });
    controller.attach(this);
  }

  /**
   * Open the overlay as soon as the native provider produces a menu, before the editor applies
   * the suggestions, so the first frame that shows the menu already places it above the prompt.
   */
  setAutocompleteProvider(provider: AutocompleteProvider): void {
    const triggerCharacters = provider.triggerCharacters;
    const wrapped: AutocompleteProvider = {
      ...(triggerCharacters ? { triggerCharacters } : {}),
      getSuggestions: async (lines, cursorLine, cursorCol, options) => {
        const suggestions = await provider.getSuggestions(lines, cursorLine, cursorCol, options);
        if (suggestions && suggestions.items.length > 0) this.controller.open();
        return suggestions;
      },
      applyCompletion: (lines, cursorLine, cursorCol, item, prefix) =>
        provider.applyCompletion(lines, cursorLine, cursorCol, item, prefix),
      ...(provider.shouldTriggerFileCompletion
        ? {
            shouldTriggerFileCompletion: (lines: string[], cursorLine: number, cursorCol: number) =>
              provider.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true,
          }
        : {}),
    };
    super.setAutocompleteProvider(wrapped);
  }

  render(width: number): string[] {
    const lines = super.render(width);
    const native = this as unknown as NativeEditorState;
    const nativeMenuHeight = native.renderedAutocompleteHeight;
    const editorHeight = lines.length - nativeMenuHeight;
    const geometry = measurePromptGeometry(this.tui, this, editorHeight);
    const list = native.autocompleteList as unknown as NativeSelectListState | undefined;
    const menuOpen = this.isShowingAutocomplete() && list !== undefined;

    if (!menuOpen) {
      if (this.controller.isOpen()) this.controller.close();
      this.frame = { geometry, menuHeight: 0, fitsAbovePrompt: false };
      return lines;
    }

    // The configured maximum is the preferred height; each frame recomputes the visible item
    // count from the space above the prompt, so shrinking and growing both take effect.
    const availableRows = geometry?.topRow ?? 0;
    const fitted = fitAutocompleteHeight(
      this.getAutocompleteMaxVisible(),
      list.filteredItems.length,
      availableRows,
    );
    const placeAbove = geometry !== undefined && fitted.maxVisible > 0;
    if (placeAbove) list.maxVisible = fitted.maxVisible;
    this.frame = { geometry, menuHeight: fitted.height, fitsAbovePrompt: placeAbove };

    if (geometry === undefined) {
      // No renderer geometry means the host integration is unsupported; keep native fallback.
      return lines;
    }
    // A temporary editor-slot dialog unmounts this editor while the native menu stays open, and
    // the overlay that drew it was closed. Re-open on the first frame after the editor returns;
    // a permanently replaced editor is never rendered again, so it cannot reopen from here.
    if (placeAbove && !this.controller.isOpen()) this.controller.open();
    // Keep the menu out of the editor's in-flow layout whether it is overlaid or has no room.
    native.renderedAutocompleteHeight = 0;
    return lines.slice(0, editorHeight);
  }

  /** Rows the native menu would occupy, laid out exactly as the editor lays them out. */
  renderMenuLines(width: number): string[] {
    const list = (this as unknown as NativeEditorState).autocompleteList;
    if (!list || !this.isShowingAutocomplete()) return [];
    const paddingX = Math.min(this.getPaddingX(), Math.max(0, Math.floor((width - 1) / 2)));
    const contentWidth = Math.max(1, width - paddingX * 2);
    const padding = " ".repeat(paddingX);
    const rendered = list.render(contentWidth);
    const menuHeight = this.frame?.menuHeight;
    if (menuHeight === 0) return [];
    // The fitted height can be one row shorter than the native result only when the scroll
    // indicator is dropped to keep the selected item visible in a single available row.
    const visible = menuHeight === undefined ? rendered : rendered.slice(0, menuHeight);
    return visible.map((line) => {
      const lineWidth = visibleWidth(line);
      return `${padding}${line}${" ".repeat(Math.max(0, contentWidth - lineWidth))}${padding}`;
    });
  }

  /** Mouse events for the menu arrive through the overlay, not through the editor's hit test. */
  handleMenuMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const list = (this as unknown as NativeEditorState).autocompleteList;
    if (!list) return undefined;
    const paddingX = Math.min(this.getPaddingX(), Math.max(0, Math.floor((event.width - 1) / 2)));
    const result = list.handleMouse?.({
      ...event,
      x: Math.max(0, event.x - paddingX),
      width: Math.max(1, event.width - paddingX * 2),
    });
    if (!result) return undefined;
    // The editor keeps keyboard focus; the menu only handles the pointer.
    return {
      handled: true,
      ...(result.render === undefined ? {} : { render: result.render }),
    };
  }

  isMenuOverlayVisible(): boolean {
    return this.frame?.fitsAbovePrompt === true;
  }

  /** False once the host replaced this editor, which leaves the overlay without a rendering owner. */
  isMountedInRenderer(): boolean {
    return this.tui.children.some((child) => containsComponent(child, this));
  }

  menuOverlayWidth(): number {
    return this.frame?.geometry?.width ?? Math.max(1, this.tui.terminal.columns);
  }

  menuOverlayColumn(): number {
    return this.frame?.geometry?.left ?? 0;
  }

  menuOverlayRow(): number {
    const frame = this.frame;
    if (!frame?.geometry) return 0;
    return Math.max(0, frame.geometry.topRow - frame.menuHeight);
  }
}
