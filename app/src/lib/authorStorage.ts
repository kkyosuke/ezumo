const AUTHOR_STORAGE_KEY = "paper_sumo_author_v1";

export function readSavedAuthorName(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.localStorage.getItem(AUTHOR_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAuthorName(name: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const trimmed = name.trim();
    if (trimmed.length > 0) {
      window.localStorage.setItem(AUTHOR_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
