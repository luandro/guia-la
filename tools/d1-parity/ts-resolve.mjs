// node --import hook: packages/db and packages/core import siblings without
// extensions (Metro and Vite resolve them; plain node does not). Retry a
// failed relative or workspace specifier as .ts or /index.ts so the parity
// runner can execute the repository itself on workerd D1.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".")) throw error;
      for (const suffix of [".ts", "/index.ts"]) {
        try {
          return nextResolve(specifier + suffix, context);
        } catch {
          // try the next suffix
        }
      }
      throw error;
    }
  },
});
