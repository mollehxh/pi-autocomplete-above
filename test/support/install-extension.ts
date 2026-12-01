import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import extensionFactory from "../../src/extension.ts";
import type { TestHost } from "./test-host.ts";

export interface InstalledExtension {
  emit(event: string, ctx?: ExtensionContext): void;
}

export function installExtension(host: TestHost): InstalledExtension {
  const handlers = new Map<string, ((event: unknown, ctx: ExtensionContext) => unknown)[]>();
  const pi = {
    on(event: string, handler: (event: unknown, ctx: ExtensionContext) => unknown) {
      const existing = handlers.get(event) ?? [];
      existing.push(handler);
      handlers.set(event, existing);
    },
    registerCommand() {},
    registerShortcut() {},
    registerFlag() {},
  } as unknown as ExtensionAPI;

  extensionFactory(pi);
  const installed: InstalledExtension = {
    emit(event, ctx) {
      for (const handler of handlers.get(event) ?? []) {
        handler({ type: event }, (ctx ?? host.getExtensionUiContext()) as unknown as ExtensionContext);
      }
    },
  };
  installed.emit("session_start");
  return installed;
}
