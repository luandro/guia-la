// node --import hook: packages/db and packages/core import siblings without
// extensions (Metro and Vite resolve them; plain node does not). Retry a
// failed relative specifier as TypeScript so the parity runner and
// compose CLI can load the repository sources directly.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      const candidates = specifier.endsWith(".js")
        ? [specifier.slice(0, -3) + ".ts"]
        : [specifier + ".ts", specifier + "/index.ts"];
      for (const candidate of candidates) {
        try {
          return nextResolve(candidate, context);
        } catch {
          // try the next candidate
        }
      }
      throw error;
    }
  },
});
