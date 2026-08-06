/**
 * Small shared DOM helpers used across modules (logging, element lookup,
 * text updates, error display). Consolidated here during the ES-module
 * migration to replace three near-identical copies that previously lived
 * in data-processing.js, gallery-manager.js, and scene-renderer.js.
 */

export function createLogger(prefix) {
  return function logDebug(message, data = null) {
    if (data !== null) {
      console.debug(`[${prefix}] ${message}`, data);
    } else {
      console.debug(`[${prefix}] ${message}`);
    }
  };
}

export function getElement(id, prefix = 'APP') {
  const element = document.getElementById(id);
  if (!element) {
    console.warn(`[${prefix}] Element not found: ${id}`);
  }
  return element;
}

export function updateElementText(elementId, text) {
  const element = document.getElementById(elementId);
  if (element) {
    element.textContent = text;
  }
}

/** Displays a dismissible error message in the #loading overlay. */
export function showError(message) {
  const loading = document.getElementById('loading');
  if (!loading) return;
  loading.style.display = 'block';
  loading.innerHTML = `
        <div class="loading-error">
            <h3>⚠️ Error</h3>
            <p>${message}</p>
            <button type="button" id="dismissErrorBtn" class="error-dismiss-btn">Close</button>
        </div>
    `;
  const dismissBtn = document.getElementById('dismissErrorBtn');
  if (dismissBtn) {
    dismissBtn.addEventListener('click', () => {
      loading.style.display = 'none';
    });
  }
}
