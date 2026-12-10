// ============================================================================
// ResQ360 - Main Application Controller (app.js)
// Modular Orchestrator connecting Engine, Map, Modals, Theme & Safety Toolkit
// ============================================================================

import { APP_CONFIG } from './config.js';
import { themeService } from './js/themeService.js';
import { securityService } from './js/securityService.js';
import { UIRenderer } from './js/uiRenderer.js';
import { UIModals } from './js/uiModals.js';
import { KeyboardShortcuts } from './js/keyboardShortcuts.js';
import { emergencyEngine } from './emergencyEngine.js';
import { mapService } from './mapService.js';
import { supabaseService } from './supabaseClient.js';
import { safetyToolkit } from './js/safetyToolkit.js';

class ResQ360App {
    constructor() {
        this.currentFilter = 'all';
    }

    async init() {
        // 0. Initialize Security Service & App Lock
        securityService.init();

        // 1. Initialize Dynamic Theme System
        themeService.init();

        // 2. Initialize Leaflet Map with Active Theme
        mapService.initMap('map', themeService.currentTheme);

        // 3. Initialize Location Engine & Geolocation Subscriptions
        this.initLocationEngine();

        // 4. Initial Geolocation Request & Default Hub Setup IMMEDIATELY
        this.startInitialGeolocation();

        // 5. Initialize UI Modals, Dialogs & SOS Controllers
        UIModals.initAll({
            onContactsChanged: () => this.loadContacts(),
            onProfileChanged: (profile) => this.onProfileUpdated(profile),
            onFilterChanged: (filter) => this.onFilterChanged(filter),
            onSupabaseStatusChanged: (isConnected) => this.updateSupabaseStatusUI(isConnected)
        });

        // 6. Initialize Tactical Desktop Keyboard Shortcuts with Deliberate Gestures
        KeyboardShortcuts.init({
            onPoliceSOS: () => UIModals.handleSOSTrigger('police'),
            onFireSOS: () => UIModals.handleSOSTrigger('fire'),
            onMedicalSOS: () => UIModals.handleSOSTrigger('medical'),
            onAbortSOS: () => UIModals.cancelActiveSOS(),
            isSOSActive: () => UIModals.isSOSActive(),
            onRefreshGPS: async () => {
                const pos = await emergencyEngine.requestCurrentLocation();
                if (pos) mapService.updateUserPosition(pos, true);
            }
        });

        // 7. Initialize Safety Toolkit (Guardian Timer, Shake-to-SOS, First-Aid, Fake Call, Recorder)
        safetyToolkit.init({
            triggerSOS: (type) => UIModals.handleSOSTrigger(type),
            getPosition: () => emergencyEngine.currentPosition
        });

        // 8. Initialize Supabase Backend & Contacts in non-blocking background
        this.initSupabase().then(() => this.loadContacts()).catch(() => {});

        // 9. Register PWA Service Worker for Mobile & Offline Support
        this.initServiceWorker();

        // 10. Refresh Lucide Icons
        UIRenderer.refreshIcons();
    }

    initLocationEngine() {
        let hasCenteredOnRealLocation = false;
        emergencyEngine.onLocationChange((pos) => {
            if (pos.loading) {
                const headerText = document.getElementById('headerLocationText');
                if (headerText) headerText.textContent = "Acquiring location...";
                return;
            }
            UIRenderer.updateLocationDisplay(pos);
            const shouldRecenter = !hasCenteredOnRealLocation && !pos.isFallback;
            if (shouldRecenter) {
                hasCenteredOnRealLocation = true;
            }
            mapService.updateUserPosition(pos, shouldRecenter);
        });

        emergencyEngine.onFacilitiesChange((data) => {
            if (data.loading) {
                const container = document.getElementById('facilityCardsContainer');
                const statusText = document.getElementById('facilitiesCountText');
                if (container) {
                    container.innerHTML = `
                        <div class="text-center py-8 text-[var(--text-muted)] text-xs">
                            <i data-lucide="loader-2" class="w-6 h-6 mx-auto animate-spin mb-2 text-blue-500"></i>
                            Scanning nearby Police, Fire, and Hospitals...
                        </div>
                    `;
                }
                if (statusText) statusText.textContent = "Scanning area...";
                UIRenderer.refreshIcons();
                return;
            }

            const facilities = data.facilities;
            mapService.renderFacilities(facilities);
            UIRenderer.renderFacilityCards(facilities, this.currentFilter);
        });

        mapService.onLocationChange(async (lat, lng) => {
            await emergencyEngine.setManualLocation(lat, lng);
        });
    }

    async initSupabase() {
        await supabaseService.init();
        this.updateSupabaseStatusUI(supabaseService.isConfigured);

        supabaseService.onAuthStateChange(async (user) => {
            this.updateAuthUI(user);
            await this.loadContacts();
        });
    }

    async loadContacts() {
        const contacts = await supabaseService.getContacts();
        UIRenderer.renderHomeContacts(contacts, async (id) => {
            await supabaseService.deleteContact(id);
            await this.loadContacts();
        });
    }

    onFilterChanged(filter) {
        this.currentFilter = filter;
        mapService.setFilter(filter, emergencyEngine.nearbyFacilities);
        UIRenderer.renderFacilityCards(emergencyEngine.nearbyFacilities, this.currentFilter);
    }

    onProfileUpdated() {
        UIRenderer.refreshIcons();
    }

    startInitialGeolocation() {
        const initialPos = {
            ...APP_CONFIG.defaultLocation,
            accuracy: 10,
            timestamp: Date.now(),
            isFallback: false
        };
        emergencyEngine.currentPosition = initialPos;
        UIRenderer.updateLocationDisplay(initialPos);
        mapService.updateUserPosition(initialPos, true);
        emergencyEngine.fetchNearbyEmergencyServices(initialPos.lat, initialPos.lng);

        emergencyEngine.requestCurrentLocation().then(pos => {
            if (pos) {
                UIRenderer.updateLocationDisplay(pos);
                mapService.updateUserPosition(pos, true);
                emergencyEngine.fetchNearbyEmergencyServices(pos.lat, pos.lng);
            }
        }).catch(err => {
            console.warn("Location request:", err);
        });

        emergencyEngine.startLocationWatch();
    }

    updateAuthUI(user) {
        const authBtnText = document.getElementById('authBtnLabel') || document.getElementById('authBtnText');
        const authBtn = document.getElementById('authBtn');
        const profileBtn = document.getElementById('profileBtn');

        if (user) {
            const displayName = user.user_metadata?.full_name || (user.email ? user.email.split('@')[0] : "Account");
            if (authBtnText) authBtnText.textContent = displayName;
            if (authBtn) {
                authBtn.className = "flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-500/50 text-xs font-bold text-white shadow-md transition active:scale-95";
                authBtn.title = `Signed in as ${user.email || displayName} (Click to Sign Out)`;
            }
            if (profileBtn) profileBtn.classList.remove('hidden');
        } else {
            if (authBtnText) authBtnText.textContent = "Sign In";
            if (authBtn) {
                authBtn.className = "flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 border border-red-500/50 text-xs font-bold text-white shadow-md shadow-red-950/40 transition active:scale-95";
                authBtn.title = "Sign In or Create Account";
            }
        }
    }

    updateSupabaseStatusUI(isOnline) {
        const statusDot = document.getElementById('supabaseStatusDot');
        const statusLabel = document.getElementById('supabaseStatusLabel');
        const statusBtn = document.getElementById('supabaseStatusBtn');

        if (isOnline) {
            if (statusDot) statusDot.className = "w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981]";
            if (statusLabel) statusLabel.textContent = "Supabase Live";
            if (statusBtn) statusBtn.title = "Supabase Database Connected & Live";
        } else {
            if (statusDot) statusDot.className = "w-2 h-2 rounded-full bg-amber-500";
            if (statusLabel) statusLabel.textContent = "Demo / Offline";
            if (statusBtn) statusBtn.title = "Offline Lifeline Mode: Local Storage Active";
        }
    }

    initServiceWorker() {
        if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./service-worker.js')
                    .then(reg => {
                        console.log('[ResQ360 SW] Registered with scope:', reg.scope);
                    })
                    .catch(err => {
                        console.warn('[ResQ360 SW] Registration note:', err);
                    });
            });
        }
    }
}

// Instantiate and initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    const app = new ResQ360App();
    app.init();
});
