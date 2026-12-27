import { useCallback, useEffect, useState } from 'react';
import {
  COMMENTARY_STYLE_STORAGE_KEY,
  normalizeCommentaryStyle,
  type CommentaryStyle,
} from '../shared/commentaryStyles';

const SYNC_EVENT = 'krikbuzz:commentary-style-change';

function readStoredStyle(): CommentaryStyle {
  try {
    return normalizeCommentaryStyle(window.localStorage.getItem(COMMENTARY_STYLE_STORAGE_KEY));
  } catch {
    return 'professional';
  }
}

export function useCommentaryStyle(): [CommentaryStyle, (style: CommentaryStyle) => void] {
  const [style, setStyleState] = useState<CommentaryStyle>(() =>
    typeof window === 'undefined' ? 'professional' : readStoredStyle()
  );

  useEffect(() => {
    const onCustom = (e: Event) => {
      const next = normalizeCommentaryStyle((e as CustomEvent<string>).detail);
      setStyleState(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === COMMENTARY_STYLE_STORAGE_KEY) {
        setStyleState(normalizeCommentaryStyle(e.newValue));
      }
    };
    window.addEventListener(SYNC_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setStyle = useCallback((next: CommentaryStyle) => {
    const normalized = normalizeCommentaryStyle(next);
    setStyleState(normalized);
    try {
      window.localStorage.setItem(COMMENTARY_STYLE_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota / privacy mode failures
    }
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: normalized }));
  }, []);

  return [style, setStyle];
}
