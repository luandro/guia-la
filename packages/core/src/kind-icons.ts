import type { CategoryId } from "./domain";

/**
 * Original line icon paths for every place kind, on a 24 by 24 stroke grid.
 * Shared by the app's Icon component and the map adapter so every surface
 * shows the exact same icon for each kind (issue #220).
 */
export const KIND_ICON_PATHS: Record<CategoryId, string> = {
  beach:
    '<path d="M12 21l1.500-12M3.500 11C5 5 11 2.500 16.500 4.500S22 11 21 13.500zM3 21h18"/>',
  restaurant:
    '<path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-7M17 14c-3 0-3-11 0-11z"/>',
  stay: '<path d="M3 19V6M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-8v6M3 13h7"/><circle cx="6.500" cy="10.500" r="1.500"/>',
  waterfall:
    '<path d="M4 4h16M8 4v11M12 4v13M16 4v11M3 19c2 0 2 1.500 4.500 1.500S10 19 12 19s2.500 1.500 4.500 1.500S19 19 21 19"/>',
  trail:
    '<path d="M8 21c0-4 8-4 8-8S8 9 8 5"/><path d="M8 5V3M16 13l3-3M8 21H5"/>',
  culture:
    '<path d="M3 9l9-5 9 5H3zM5 9v9M10 9v9M14 9v9M19 9v9M3 18h18M2 21h20"/>',
  attraction:
    '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/>',
  service:
    '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
};
