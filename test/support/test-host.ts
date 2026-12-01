import { Terminal as HeadlessTerminal } from "@xterm/headless";

import { CustomEditor, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  CombinedAutocompleteProvider,
  Container,
  KeybindingsManager,
  ScrollView,
  TUI_KEYBINDINGS,
  Text,
  TuiAltScreen,
  TuiMainScreen,
  VStack,
  setKeybindings,
  visibleWidth,
  type AutocompleteProvider,
  type Component,
  type EditorComponent,
  type EditorTheme,
  type KeybindingsManager as TuiKeybindingsManager,
  type OverlayHandle,
  type OverlayOptions,
  type SelectListTheme,
  type Terminal,
  type TUI,
} from "@earendil-works/pi-tui";

export type HostMode = "regular" | "fullscreen";

export type EditorFactory = NonNullable<Parameters<ExtensionContext["ui"]["setEditorComponent"]>[0]>;

class RecordingTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  output = "";
  inputHandler: ((data: string) => void) | undefined;
  resizeHandler: (() => void) | undefined;

  constructor(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize?: () => void): void {
    this.inputHandler = onInput;
    this.resizeHandler = onResize;
  }

  stop(): void {
    this.inputHandler = undefined;
    this.resizeHandler = undefined;
  }

  write(data: string): void {
    this.output += data;
  }

  drainInput(): Promise<void> {
    return Promise.resolve();
  }

  moveBy(): void {}

  hideCursor(): void {}

  showCursor(): void {}

  clearLine(): void {}

  clearFromCursor(): void {}

  clearScreen(): void {}

  setTitle(): void {}

  setProgress(): void {}

  setProgramStatus(): void {}

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.resizeHandler?.();
  }
}

/** Identity styling keeps rendered assertions readable; both native and overlay paths share it. */
const identity = (text: string): string => text;
const selectListTheme: SelectListTheme = {
  selectedPrefix: identity,
  selectedText: identity,
  description: identity,
  scrollInfo: identity,
  noMatch: identity,
};

const editorTheme: EditorTheme = {
  borderColor: identity,
  selectList: selectListTheme,
};

export interface CommandFixture {
  name: string;
  description?: string;
}

export interface TestHostOptions {
  mode?: HostMode;
  columns?: number;
  rows?: number;
  transcriptLines?: number;
  autocompleteMaxVisible?: number;
  paddingX?: number;
  commands?: CommandFixture[];
  buildProvider?: (cwd: string) => AutocompleteProvider;
  cwd?: string;
}

interface PendingOverlay {
  component: Component;
  handle: OverlayHandle;
}

/**
 * Reproduces the parts of Pi's interactive host that the extension integrates with:
 * the component tree from `interactive-mode`/`chat-viewport`, the real `CustomEditor`,
 * the real autocomplete provider, and the real `TuiMainScreen`/`TuiAltScreen` renderer.
 * Only the terminal device and the `ctx.ui` facade are substituted.
 */
export class TestHost {
  readonly terminal: RecordingTerminal;
  readonly tui: TuiMainScreen | TuiAltScreen;
  readonly documentContainer = new Container();
  readonly pendingMessagesContainer = new Container();
  readonly statusContainer = new Container();
  readonly widgetContainerAbove = new Container();
  readonly editorContainer = new Container();
  readonly widgetContainerBelow = new Container();
  readonly footerContainer = new Container();
  readonly keybindings: TuiKeybindingsManager;
  readonly cwd: string;
  readonly provider: AutocompleteProvider;

  editor: EditorComponent;
  editorFactory: EditorFactory | undefined;
  dialogs: string[] = [];
  overlays: PendingOverlay[] = [];

  private defaultEditor: CustomEditor;
  private readonly editorSlotDialogs: Component[] = [];
  private autocompleteMaxVisible: number;
  private paddingX: number;
  private screen: HeadlessTerminal;
  private consumedOutput = 0;

  constructor(options: TestHostOptions = {}) {
    const columns = options.columns ?? 100;
    const rows = options.rows ?? 32;
    const mode = options.mode ?? "regular";
    this.cwd = options.cwd ?? process.cwd();
    this.terminal = new RecordingTerminal(columns, rows);
    this.screen = new HeadlessTerminal({ cols: columns, rows, scrollback: 200, allowProposedApi: true });
    this.keybindings = new KeybindingsManager(TUI_KEYBINDINGS);
    setKeybindings(this.keybindings);
    this.autocompleteMaxVisible = options.autocompleteMaxVisible ?? 5;
    this.paddingX = options.paddingX ?? 0;

    this.tui =
      mode === "fullscreen"
        ? new TuiAltScreen(this.terminal, false, undefined, { mouse: true, copyOnSelect: false })
        : new TuiMainScreen(this.terminal, false);

    const transcript = new Container();
    const transcriptLines = options.transcriptLines ?? 24;
    for (let index = 1; index <= transcriptLines; index++) {
      transcript.addChild(new Text(`transcript-${String(index).padStart(2, "0")}`, 0, 0));
    }
    this.documentContainer.addChild(transcript);
    this.footerContainer.addChild(new Text("footer", 0, 0));

    this.defaultEditor = new CustomEditor(this.tui as TUI, editorTheme, this.keybindings as never, {
      paddingX: this.paddingX,
      autocompleteMaxVisible: this.autocompleteMaxVisible,
      embedWorkingStatus: false,
    });
    this.editor = this.defaultEditor;
    this.editorContainer.addChild(this.editor);
    this.provider = options.buildProvider
      ? options.buildProvider(this.cwd)
      : new CombinedAutocompleteProvider(options.commands ?? [], this.cwd);
    this.defaultEditor.setAutocompleteProvider(this.provider);

    const roots = [
      this.documentContainer,
      this.pendingMessagesContainer,
      this.statusContainer,
      this.widgetContainerAbove,
      this.editorContainer,
      this.widgetContainerBelow,
      this.footerContainer,
    ];
    for (const root of roots) {
      this.tui.addChild(root);
    }
    if (mode === "fullscreen") {
      const transcriptView = new ScrollView(this.documentContainer, { follow: "end", primary: true });
      const dock = new VStack([
        { component: this.pendingMessagesContainer, shrink: 1, minSize: 0 },
        { component: this.statusContainer, shrink: 1, minSize: 0 },
        { component: this.widgetContainerAbove, shrink: 1, minSize: 0 },
        { component: this.editorContainer, shrink: 1, minSize: 3 },
        { component: this.widgetContainerBelow, shrink: 1, minSize: 0 },
        { component: this.footerContainer, shrink: 1, minSize: 0 },
      ]);
      const root = new VStack([
        { component: transcriptView, basis: 0, grow: 1, shrink: 1, minSize: 1 },
        { component: dock, basis: "auto", grow: 0, shrink: 1, minSize: 1 },
      ]);
      (this.tui as TuiAltScreen).setLayoutRoot(root);
    }

    this.tui.setFocus(this.editor as Component);
  }

  start(): void {
    this.tui.start();
  }

  stop(): void {
    this.tui.stop({ preserveScreen: true });
  }

  getExtensionUiContext(): {
    mode: "tui";
    hasUI: true;
    ui: {
      getEditorComponent(): EditorFactory | undefined;
      setEditorComponent(factory: EditorFactory | undefined): void;
      custom<T>(
        factory: (tui: TUI, theme: EditorTheme, keybindings: TuiKeybindingsManager, done: (result: T) => void) => Component,
        options?: { overlay?: boolean; overlayOptions?: OverlayOptions | (() => OverlayOptions); onHandle?: (handle: OverlayHandle) => void },
      ): Promise<T>;
    };
  } {
    return {
      mode: "tui",
      hasUI: true,
      ui: {
        getEditorComponent: () => this.editorFactory,
        setEditorComponent: (factory) => this.setEditorComponent(factory),
        custom: (factory, options) => this.showExtensionCustom(factory, options),
      },
    };
  }

  /** Mirrors `InteractiveMode.setCustomEditorComponent` for the parts the extension relies on. */
  setEditorComponent(factory: EditorFactory | undefined): void {
    this.editorFactory = factory;
    const currentText = this.editor.getExpandedText?.() ?? this.editor.getText();
    this.editorContainer.clear();
    if (!factory) {
      this.defaultEditor.setText(currentText);
      this.editor = this.defaultEditor;
      this.editorContainer.addChild(this.editor);
      this.tui.setFocus(this.editor as Component);
      return;
    }
    const newEditor = factory(this.tui as TUI, editorTheme, this.keybindings as never);
    newEditor.onSubmit = this.defaultEditor.onSubmit;
    newEditor.onChange = this.defaultEditor.onChange;
    newEditor.setText(currentText);
    if (newEditor.borderColor !== undefined) {
      newEditor.borderColor = this.defaultEditor.borderColor;
    }
    if (newEditor.setPaddingX !== undefined) {
      newEditor.setPaddingX(this.defaultEditor.getPaddingX());
    }
    if (newEditor.setAutocompleteMaxVisible !== undefined) {
      newEditor.setAutocompleteMaxVisible(this.defaultEditor.getAutocompleteMaxVisible());
    }
    if (newEditor.setAutocompleteProvider) {
      newEditor.setAutocompleteProvider(this.provider);
    }
    this.editor = newEditor;
    this.editorContainer.addChild(this.editor);
    this.tui.setFocus(this.editor as Component);
    this.tui.requestRender();
  }

  /** Mirrors `InteractiveMode.showExtensionCustom` for the overlay path. */
  showExtensionCustom<T>(
    factory: (tui: TUI, theme: EditorTheme, keybindings: TuiKeybindingsManager, done: (result: T) => void) => Component,
    options?: { overlay?: boolean; overlayOptions?: OverlayOptions | (() => OverlayOptions); onHandle?: (handle: OverlayHandle) => void },
  ): Promise<T> {
    return new Promise<T>((resolve) => {
      const overlayOptions =
        typeof options?.overlayOptions === "function" ? options.overlayOptions() : options?.overlayOptions;
      let handle: OverlayHandle | undefined;
      let closed = false;
      const done = (result: T): void => {
        if (closed) return;
        closed = true;
        if (handle) {
          handle.hide();
          this.overlays = this.overlays.filter((overlay) => overlay.handle !== handle);
        }
        try {
          (component as Component & { dispose?: () => void }).dispose?.();
        } catch {
          // Ignore dispose errors, as the host does.
        }
        resolve(result);
      };
      const component = factory(this.tui as TUI, editorTheme, this.keybindings, done);
      handle = this.tui.showOverlay(component, overlayOptions);
      this.overlays.push({ component, handle });
      options?.onHandle?.(handle);
    });
  }

  /**
   * Mirrors `InteractiveMode.pushExtensionDialog`: the dialog takes the editor slot while the
   * editor component itself stays alive but is no longer part of the rendered tree.
   */
  showEditorSlotDialog(component: Component): void {
    this.editorSlotDialogs.push(component);
    this.showTopEditorSlotDialog();
  }

  /** Mirrors `InteractiveMode.removeExtensionDialog`: restoring the editor slot re-renders it. */
  dismissEditorSlotDialog(component: Component): void {
    const index = this.editorSlotDialogs.indexOf(component);
    if (index === -1) return;
    this.editorSlotDialogs.splice(index, 1);
    if (index === this.editorSlotDialogs.length) this.showTopEditorSlotDialog();
  }

  /** Mirrors `InteractiveMode.showTopExtensionDialog`. */
  private showTopEditorSlotDialog(): void {
    const top = this.editorSlotDialogs.at(-1);
    const component = top ?? (this.editor as Component);
    this.editorContainer.clear();
    this.editorContainer.addChild(component);
    this.tui.setFocus(component);
    this.tui.requestRender();
  }

  /** Mirrors `InteractiveMode.resetExtensionUI`: drop overlays and the custom editor. */
  resetExtensionUi(): void {
    for (const overlay of [...this.overlays].reverse()) {
      overlay.handle.hide();
    }
    this.overlays = [];
    this.setEditorComponent(undefined);
  }

  send(data: string): void {
    this.terminal.inputHandler?.(data);
  }

  /** Resize both the renderer's terminal and the emulated screen so the viewport stays consistent. */
  resize(columns: number, rows: number): void {
    this.screen.resize(columns, rows);
    this.terminal.resize(columns, rows);
  }

  async settle(): Promise<void> {
    for (let index = 0; index < 6; index++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    }
    this.tui.renderNow();
    await this.feedScreen();
  }

  /** Render and flush exactly one frame, to observe transition frames before they settle. */
  async renderFrame(): Promise<void> {
    this.tui.renderNow();
    await this.feedScreen();
  }

  private async feedScreen(): Promise<void> {
    const chunk = this.terminal.output.slice(this.consumedOutput);
    if (chunk.length === 0) return;
    this.consumedOutput = this.terminal.output.length;
    await new Promise<void>((resolve) => this.screen.write(chunk, resolve));
  }

  /** Visible viewport rows of the emulated terminal, trailing blanks trimmed. */
  screenRows(): string[] {
    const buffer = this.screen.buffer.active;
    const rows: string[] = [];
    for (let row = 0; row < this.screen.rows; row++) {
      rows.push(buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? "");
    }
    return rows;
  }

  screenText(): string {
    return this.screenRows().join("\n");
  }

  isFullWidthBorder(row: string): boolean {
    const trimmed = row.trim();
    if (trimmed.length === 0) return false;
    return visibleWidth(trimmed) === this.terminal.columns && /^─+$/.test(trimmed);
  }

  /** Rows of the prompt's top and bottom border in the current viewport. */
  promptBorders(): { top: number; bottom: number } {
    const rows = this.screenRows();
    const borders: number[] = [];
    rows.forEach((row, index) => {
      if (this.isFullWidthBorder(row)) borders.push(index);
    });
    if (borders.length < 2) {
      throw new Error(`prompt borders not found in:\n${rows.map((row, index) => `${index}: ${row}`).join("\n")}`);
    }
    return { top: borders[borders.length - 2], bottom: borders[borders.length - 1] };
  }

  rowsBetween(startInclusive: number, endExclusive: number): string[] {
    return this.screenRows().slice(startInclusive, endExclusive);
  }
}

export function strip(text: string): string {
  return text.replace(/\u001b\[[0-9;?]*[a-zA-Z]/g, "");
}
