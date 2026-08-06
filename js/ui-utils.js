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

  const errorContainer = document.createElement('div');
  errorContainer.className = 'loading-error';

  const title = document.createElement('h3');
  title.textContent = '⚠️ Error';

  const messageElement = document.createElement('p');
  messageElement.textContent = String(message);

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.id = 'dismissErrorBtn';
  dismissBtn.className = 'error-dismiss-btn';
  dismissBtn.textContent = 'Close';
  dismissBtn.addEventListener('click', () => {
    loading.style.display = 'none';
  });

  errorContainer.append(title, messageElement, dismissBtn);
  loading.style.display = 'block';
  loading.replaceChildren(errorContainer);
}
