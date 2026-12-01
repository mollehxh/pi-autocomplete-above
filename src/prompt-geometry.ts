import type { Component, Terminal, TUI } from "@earendil-works/pi-tui";

/** Screen-space position and width of the prompt's first row. */
export interface PromptGeometry {
  /** Zero-based row in the renderer's composited screen. */
  topRow: number;
  /** Zero-based column where the prompt starts. */
  left: number;
  /** Width the prompt was laid out with. */
  width: number;
}

interface LayoutBoxLike {
  component: Component;
  rect: { x: number; y: number; width: number; height: number };
  clip: { x: number; y: number; width: number; height: number };
  children: readonly LayoutBoxLike[];
}

interface LayoutFrameLike {
  root: LayoutBoxLike;
}

interface MainScreenRenderState {
  mode: string;
  terminal: Terminal;
  children: readonly Component[];
  childLines?: {
    width: number;
    children: readonly Component[];
    parts: readonly (readonly string[])[];
  };
  currentLayout?: LayoutFrameLike;
}

function containsComponent(root: Component, target: Component): boolean {
  if (root === target) return true;
  const children = (root as { children?: Component[] }).children;
  if (!Array.isArray(children)) return false;
  return children.some((child) => containsComponent(child, target));
}

function findEditorBox(root: LayoutBoxLike | undefined, editor: Component): LayoutBoxLike | undefined {
  if (!root) return undefined;
  if (root.component === editor) return root;
  // Plain containers are layout leaves, so the box that owns the editor is its direct parent's box.
  const children = (root.component as { children?: Component[] }).children;
  if (Array.isArray(children) && children.includes(editor)) return root;
  for (const child of root.children) {
    const found = findEditorBox(child, editor);
    if (found) return found;
  }
  return undefined;
}

/**
 * Locate the prompt in the renderer's current screen.
 *
 * Pi's renderer exposes no public component-bounds API. Main-screen mode exposes the rendered
 * child lines of the previous frame, and fullscreen mode exposes the previous layout frame.
 * The previous-frame values only move by one line when the prompt or transcript changes in the
 * same frame; the editor's own current height is always substituted, so the measured top row
 * follows the prompt as it grows.
 */
export function measurePromptGeometry(
  tui: TUI,
  editor: Component,
  editorHeight: number,
): PromptGeometry | undefined {
  const state = tui as unknown as MainScreenRenderState;
  const terminal = state.terminal;
  const terminalWidth = Math.max(1, terminal.columns);
  const terminalHeight = Math.max(1, terminal.rows);

  if (state.mode === "fullscreen") {
    const box = findEditorBox(state.currentLayout?.root, editor);
    if (!box) return undefined;
    return {
      topRow: Math.max(box.rect.y, box.clip.y),
      left: Math.max(box.rect.x, box.clip.x),
      width: Math.max(1, box.rect.width),
    };
  }

  const rendered = state.childLines;
  if (!rendered) return undefined;
  const editorIndex = rendered.children.findIndex((child) => containsComponent(child, editor));
  if (editorIndex < 0) return undefined;

  let totalLines = editorHeight;
  let linesBelowEditor = 0;
  for (let index = 0; index < rendered.children.length; index++) {
    if (index === editorIndex) continue;
    const height = rendered.parts[index]?.length ?? 0;
    totalLines += height;
    if (index > editorIndex) linesBelowEditor += height;
  }
  if (rendered.width !== terminalWidth) {
    // The previous frame wrapped at another width; only the bottom-anchored case is reliable.
    totalLines = terminalHeight;
  }

  const viewportTop = Math.max(0, totalLines - terminalHeight);
  return {
    topRow: Math.max(0, totalLines - linesBelowEditor - editorHeight - viewportTop),
    left: 0,
    width: terminalWidth,
  };
}

/** Visible item rows and total rendered rows for a menu constrained to the space above the prompt. */
export interface FittedAutocompleteHeight {
  /** Item rows the native list may show; zero means the menu cannot be placed above the prompt. */
  maxVisible: number;
  /** Rows the menu occupies, including the native scroll indicator when it fits. */
  height: number;
}

/**
 * Fit the native autocomplete menu into the rows above the prompt.
 *
 * `preferredMaxVisible` is the configured maximum and is never treated as the final value: space
 * can shrink or grow between frames. The native list adds one scroll-indicator row whenever not
 * all items fit, so that row is budgeted from `availableRows`. When only one row is available the
 * selected item is shown without the indicator; with no rows the menu cannot be placed and callers
 * must keep it out of the in-flow layout instead of moving it below the prompt.
 */
export function fitAutocompleteHeight(
  preferredMaxVisible: number,
  itemCount: number,
  availableRows: number,
): FittedAutocompleteHeight {
  const total = Math.max(0, itemCount);
  const available = Math.max(0, availableRows);
  if (total === 0 || available === 0) return { maxVisible: 0, height: 0 };

  const preferred = Math.max(1, preferredMaxVisible);
  const preferredVisible = Math.min(preferred, total);
  const preferredHeight = preferredVisible + (preferredVisible < total ? 1 : 0);
  if (preferredHeight <= available) return { maxVisible: preferredVisible, height: preferredHeight };

  if (available === 1) return { maxVisible: 1, height: 1 };
  const maxVisible = Math.min(preferred, total, available - 1);
  return { maxVisible, height: maxVisible + 1 };
}
