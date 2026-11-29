'use client';

import { useEffect } from 'react';

/**
 * Synchronizes programmatic aria-invalid state with native :user-invalid
 * after user interaction (blur/change/submit), avoiding premature errors on page load.
 */
export function FormAriaSync() {
  useEffect(() => {
    const flagged = new WeakSet<Element>();
    const dirtyFallback = new WeakMap<Element, { interacted: boolean; blurred: boolean }>();
    const supportsUserInvalid = CSS.supports('selector(:user-invalid)');

    const syncControl = (el: EventTarget | null) => {
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) {
        return;
      }

      const invalid = supportsUserInvalid
        ? el.matches(':user-invalid')
        : Boolean(dirtyFallback.get(el)?.blurred && !el.validity.valid);

      if (!supportsUserInvalid) {
        el.classList.toggle('user-invalid-fallback', invalid);
      }

      const errorId = el.dataset.error;
      const linkError = (shown: boolean) => {
        if (!errorId) return;
        const ids = (el.getAttribute('aria-describedby') || '')
          .split(/\s+/)
          .filter((id) => id && id !== errorId);
        if (shown) ids.push(errorId);
        if (ids.length > 0) {
          el.setAttribute('aria-describedby', ids.join(' '));
        } else {
          el.removeAttribute('aria-describedby');
        }
      };

      if (invalid) {
        el.setAttribute('aria-invalid', 'true');
        linkError(true);
        flagged.add(el);
      } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
        el.setAttribute('aria-invalid', 'false');
        linkError(false);
        flagged.delete(el);
      }
    };

    const onBlur = (e: Event) => {
      if (e.target instanceof Element) {
        const state = dirtyFallback.get(e.target) ?? { interacted: false, blurred: false };
        state.blurred = true;
        dirtyFallback.set(e.target, state);
      }
      syncControl(e.target);
    };

    const onInput = (e: Event) => {
      if (e.target instanceof Element) {
        const state = dirtyFallback.get(e.target) ?? { interacted: false, blurred: false };
        state.interacted = true;
        dirtyFallback.set(e.target, state);
      }
      syncControl(e.target);
    };

    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) {
        dirtyFallback.set(e.target, { interacted: true, blurred: true });
      }
      syncControl(e.target);
    };

    document.querySelectorAll('input, select, textarea').forEach((el) => {
      if (!el.hasAttribute('aria-invalid')) {
        el.setAttribute('aria-invalid', 'false');
      }
    });

    document.addEventListener('blur', onBlur, true);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onBlur, true);
    document.addEventListener('invalid', onInvalid, true);

    return () => {
      document.removeEventListener('blur', onBlur, true);
      document.removeEventListener('input', onInput);
      document.removeEventListener('change', onBlur, true);
      document.removeEventListener('invalid', onInvalid, true);
    };
  }, []);

  return null;
}
