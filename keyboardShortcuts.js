// ============================================================================
// ResQ360 - Keyboard Shortcuts Handler (js/keyboardShortcuts.js)
// Tactical Hotkeys for Desktop / Laptop Navigation with Deliberate SOS Gestures
// ============================================================================

export class KeyboardShortcuts {
    static init({ onPoliceSOS, onFireSOS, onMedicalSOS, onAbortSOS, onRefreshGPS, onSearchFocus, isSOSActive }) {
        // Active key hold timers to require deliberate 1-second hold
        const activeKeyHoldTimers = new Map();

        const checkSOSActive = () => {
            if (typeof isSOSActive === 'function') {
                return isSOSActive();
            }
            const modal = document.getElementById('sosActiveModal');
            return modal && !modal.classList.contains('hidden');
        };

        window.addEventListener('keydown', (e) => {
            // Ignore keystrokes when typing inside inputs or textareas
            const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
            const isTyping = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';

            // Cmd+K or Ctrl+K: Focus Search (works anywhere)
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                const searchInput = document.getElementById('locationSearchInput') || document.getElementById('mapSearchInput');
                if (searchInput) {
                    searchInput.focus();
                    searchInput.select();
                }
                if (typeof onSearchFocus === 'function') onSearchFocus();
                return;
            }

            // Escape: ONLY cancel active SOS if an SOS is actually active
            if (e.key === 'Escape') {
                const sosRunning = checkSOSActive();
                if (sosRunning) {
                    e.preventDefault();
                    if (typeof onAbortSOS === 'function') onAbortSOS();
                    return;
                }

                // Close any open non-emergency dialogs
                const realModalSelector = [
                    '#authModal',
                    '#profileModal',
                    '#contactModal',
                    '#supabaseSettingsModal',
                    '#mobileModal',
                    '#locationSearchModal',
                    '#securitySettingsModal',
                    '#safetyToolkitModal'
                ].join(', ');

                document.querySelectorAll(realModalSelector).forEach(modal => {
                    modal.classList.add('hidden');
                });
                return;
            }

            if (isTyping) return;

            const key = e.key.toLowerCase();
            const isShift = e.shiftKey;

            // Deliberate Gesture 1: Shift + Key (Instant Trigger)
            if (isShift) {
                if (key === 'p' || key === '!') { // Shift+1 is '!' on standard keyboards
                    e.preventDefault();
                    if (typeof onPoliceSOS === 'function') onPoliceSOS();
                    return;
                }
                if (key === 'f' || key === '@') { // Shift+2 is '@'
                    e.preventDefault();
                    if (typeof onFireSOS === 'function') onFireSOS();
                    return;
                }
                if (key === 'm' || key === '#') { // Shift+3 is '#'
                    e.preventDefault();
                    if (typeof onMedicalSOS === 'function') onMedicalSOS();
                    return;
                }
            }

            // Deliberate Gesture 2: Hold key for 1.0 second (prevents accidental stray tap)
            if (!e.repeat && (key === 'p' || key === '1' || key === 'f' || key === '2' || key === 'm' || key === '3')) {
                if (!activeKeyHoldTimers.has(key)) {
                    const timer = setTimeout(() => {
                        activeKeyHoldTimers.delete(key);
                        if (key === 'p' || key === '1') {
                            if (typeof onPoliceSOS === 'function') onPoliceSOS();
                        } else if (key === 'f' || key === '2') {
                            if (typeof onFireSOS === 'function') onFireSOS();
                        } else if (key === 'm' || key === '3') {
                            if (typeof onMedicalSOS === 'function') onMedicalSOS();
                        }
                    }, 1000);
                    activeKeyHoldTimers.set(key, timer);
                }
                return;
            }

            // 'R' -> Refresh GPS Location
            if (key === 'r') {
                e.preventDefault();
                if (typeof onRefreshGPS === 'function') onRefreshGPS();
            }
        });

        // Release hold timer if key is released before 1.0 second
        window.addEventListener('keyup', (e) => {
            const key = e.key.toLowerCase();
            if (activeKeyHoldTimers.has(key)) {
                clearTimeout(activeKeyHoldTimers.get(key));
                activeKeyHoldTimers.delete(key);
            }
        });
    }
}
