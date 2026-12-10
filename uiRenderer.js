// ============================================================================
// ResQ360 - UI Renderer (js/uiRenderer.js)
// DOM Component Rendering, Telemetry HUD, Facility Cards & Contacts with XSS Protection
// ============================================================================

import { APP_CONFIG, EMERGENCY_CATEGORIES } from '../config.js';
import { emergencyEngine } from '../emergencyEngine.js';

/**
 * Robust HTML escaping helper to protect against Cross-Site Scripting (XSS)
 * Used on all dynamic user input, contact data, and OpenStreetMap Overpass data.
 */
export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export class UIRenderer {
    static refreshIcons() {
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    /**
     * Updates header address, coordinates, and live movement telemetry HUD
     */
    static updateLocationDisplay(pos) {
        const headerText = document.getElementById('headerLocationText');
        const addressText = document.getElementById('currentAddressDisplay');
        const coordsText = document.getElementById('coordinatesDisplay');
        const accuracyBadge = document.getElementById('locationAccuracyBadge');
        const openMapsBtn = document.getElementById('openGoogleMapsBtn');

        // Movement Telemetry DOM Elements
        const telemetrySpeed = document.getElementById('telemetrySpeed');
        const telemetryHeading = document.getElementById('telemetryHeading');
        const telemetryCompassIcon = document.getElementById('telemetryCompassIcon');
        const telemetryDistance = document.getElementById('telemetryDistance');
        const motionDot = document.getElementById('motionDot');

        let sourceLabel = "Live GPS";
        if (pos.isIPLocation) sourceLabel = "Live Wi-Fi/IP";
        else if (pos.isManual) sourceLabel = "Custom Pinned";
        else if (pos.isFallback) sourceLabel = "Default Area";

        const safeAddress = escapeHtml(pos.address || "Resolving address...");
        const safeShortAddress = pos.address ? escapeHtml(pos.address.split(',')[0]) : `${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}`;

        if (headerText) headerText.textContent = safeShortAddress;
        if (addressText) addressText.textContent = safeAddress;
        if (coordsText) coordsText.textContent = `Lat: ${pos.lat.toFixed(5)} | Lng: ${pos.lng.toFixed(5)}`;
        if (accuracyBadge) {
            accuracyBadge.textContent = `⚡ ${sourceLabel} (±${pos.accuracy || 10}m)`;
            accuracyBadge.className = pos.isFallback 
                ? "text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400"
                : "text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400";
        }
        if (openMapsBtn) openMapsBtn.href = `https://www.google.com/maps?q=${encodeURIComponent(pos.lat)},${encodeURIComponent(pos.lng)}`;

        // Update Live Movement Telemetry HUD
        const speed = pos.speedKmH !== undefined && pos.speedKmH !== null ? pos.speedKmH.toFixed(1) : "0.0";
        const headingDeg = (pos.heading !== undefined && pos.heading !== null) ? Math.round(pos.heading) : 0;
        const headingCard = pos.headingCardinal || "N";
        const distM = pos.totalDistanceMeters || 0;
        const distText = distM >= 1000 ? `${(distM / 1000).toFixed(2)} km` : `${distM} m`;

        if (telemetrySpeed) telemetrySpeed.textContent = `${speed} km/h`;
        if (telemetryHeading) telemetryHeading.textContent = `${headingCard} (${headingDeg}°)`;
        if (telemetryCompassIcon) telemetryCompassIcon.style.transform = `rotate(${headingDeg}deg)`;
        if (telemetryDistance) telemetryDistance.textContent = distText;

        if (motionDot) {
            if (pos.isMoving) {
                motionDot.className = "w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#06b6d4] animate-pulse";
            } else {
                motionDot.className = "w-2.5 h-2.5 rounded-full bg-slate-500";
            }
        }
    }

    /**
     * Renders emergency service facility cards (Police, Fire, Hospital)
     */
    static renderFacilityCards(facilities, currentFilter = 'all') {
        const container = document.getElementById('facilityCardsContainer');
        const countBadge = document.getElementById('nearestCountBadge');
        const statusText = document.getElementById('facilitiesCountText');

        if (!container) return;

        const allItems = [
            ...(facilities.police || []).map(f => ({ ...f, category: 'police' })),
            ...(facilities.fire || []).map(f => ({ ...f, category: 'fire' })),
            ...(facilities.medical || []).map(f => ({ ...f, category: 'medical' }))
        ];

        // Apply active filter
        const filtered = currentFilter === 'all' 
            ? allItems 
            : allItems.filter(f => f.category === currentFilter);

        // Sort by distance
        filtered.sort((a, b) => a.distanceKm - b.distanceKm);

        if (countBadge) countBadge.textContent = `${filtered.length} found`;
        if (statusText) statusText.textContent = `Showing ${filtered.length} emergency facilities nearby`;

        if (filtered.length === 0) {
            container.innerHTML = `
                <div class="text-center py-6 text-[var(--text-muted)] text-xs">
                    <p>No facilities found within current radius.</p>
                    <p class="text-[11px] opacity-75 mt-1">Try expanding the search radius in the map toolbar.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = filtered.map(item => {
            const cat = EMERGENCY_CATEGORIES[item.category.toUpperCase()] || EMERGENCY_CATEGORIES.POLICE;
            const safeName = escapeHtml(item.name || 'Emergency Facility');
            const safeAddress = escapeHtml(item.address || 'Nearby Area');
            const safeDistance = escapeHtml(item.distanceFormatted || 'Nearby');
            const phone = item.phone || cat.defaultHotline;
            const safePhone = escapeHtml(phone);
            const cleanPhone = phone.replace(/[^0-9+]/g, '');
            const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(item.lat)},${encodeURIComponent(item.lng)}`;

            let badgeIconHtml = '';
            if (item.category === 'police') {
                badgeIconHtml = `
                    <div class="w-9 h-9 rounded-xl bg-blue-600/30 border border-blue-400/50 flex items-center justify-center flex-shrink-0 shadow-md">
                        <svg viewBox="0 0 24 24" class="w-5 h-5 text-white" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="#1e40af" stroke="#ffffff"/>
                            <path d="M12 8l1.3 2.6 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4L12 8z" fill="#fbbf24" stroke="#f59e0b" stroke-width="0.8"/>
                        </svg>
                    </div>
                `;
            } else if (item.category === 'fire') {
                badgeIconHtml = `
                    <div class="w-9 h-9 rounded-xl bg-orange-600/30 border border-orange-400/50 flex items-center justify-center flex-shrink-0 shadow-md">
                        <svg viewBox="0 0 24 24" class="w-5 h-5 text-white" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" fill="#ea580c" stroke="#ffffff"/>
                        </svg>
                    </div>
                `;
            } else {
                badgeIconHtml = `
                    <div class="w-9 h-9 rounded-xl bg-red-600/30 border border-red-400/50 flex items-center justify-center flex-shrink-0 shadow-md">
                        <svg viewBox="0 0 24 24" class="w-5 h-5 text-white" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="#be123c" stroke="#ffffff"/>
                            <rect x="10" y="8" width="4" height="8" rx="1" fill="#ffffff"/>
                            <rect x="8" y="10" width="8" height="4" rx="1" fill="#ffffff"/>
                        </svg>
                    </div>
                `;
            }

            return `
                <div class="p-3.5 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] hover:border-[var(--border-highlight)] transition-all flex flex-col gap-2.5 shadow-sm">
                    <div class="flex items-start justify-between gap-2">
                        <div class="flex items-center gap-2.5 min-w-0">
                            ${badgeIconHtml}
                            <div class="min-w-0">
                                <h4 class="font-bold text-xs text-[var(--text-primary)] leading-tight truncate">${safeName}</h4>
                                <p class="text-[11px] text-[var(--text-muted)] truncate max-w-[190px] mt-0.5">${safeAddress}</p>
                            </div>
                        </div>
                        <span class="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-emerald-400 border border-[var(--border-primary)] whitespace-nowrap flex-shrink-0">
                            ⚡ ${safeDistance}
                        </span>
                    </div>

                    <div class="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-primary)]">
                        <a href="tel:${cleanPhone}" class="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-[11px] font-bold text-emerald-400 transition text-center active:scale-95 shadow-sm min-h-[44px]">
                            <i data-lucide="phone" class="w-3.5 h-3.5"></i> Call (${safePhone})
                        </a>
                        <a href="${directionsUrl}" target="_blank" rel="noopener" class="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-[11px] font-bold text-blue-400 transition text-center active:scale-95 shadow-sm min-h-[44px]">
                            <i data-lucide="compass" class="w-3.5 h-3.5"></i> Route
                        </a>
                    </div>
                </div>
            `;
        }).join('');

        this.refreshIcons();
    }

    /**
     * Renders home emergency contacts with XSS protection and 44px touch targets
     */
    static renderHomeContacts(contacts, onDeleteContact) {
        const container = document.getElementById('homeContactsContainer');
        if (!container) return;

        if (!contacts || contacts.length === 0) {
            container.innerHTML = `
                <div class="text-center py-4 text-[var(--text-muted)] text-xs">
                    No emergency contacts added yet. Click "+ Add" above.
                </div>
            `;
            return;
        }

        container.innerHTML = contacts.map(c => {
            const cleanPhone = (c.phone_number || '').replace(/[^0-9+]/g, '');
            const coords = emergencyEngine.currentPosition || APP_CONFIG.defaultLocation;
            const mapsLink = `https://maps.google.com/?q=${coords.lat},${coords.lng}`;
            const msg = `🚨 EMERGENCY ALERT: I need immediate help! My current location: ${mapsLink}`;
            const whatsappUrl = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(msg)}`;

            const safeName = escapeHtml(c.name || 'Contact');
            const safePhone = escapeHtml(c.phone_number || '');
            const safeRel = escapeHtml(c.relationship || 'Family');
            const safeInitial = escapeHtml((c.name || '?').charAt(0).toUpperCase());
            const safeId = escapeHtml(c.id || '');

            return `
                <div class="p-3 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] flex items-center justify-between gap-2.5 shadow-sm">
                    <div class="flex items-center gap-2.5 min-w-0">
                        <div class="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-500 flex items-center justify-center font-bold text-xs flex-shrink-0">
                            ${safeInitial}
                        </div>
                        <div class="min-w-0">
                            <div class="flex items-center gap-1.5 flex-wrap">
                                <h4 class="font-bold text-xs text-[var(--text-primary)] leading-none truncate">${safeName}</h4>
                                ${c.is_primary ? '<span class="text-[9px] px-1.5 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 font-mono font-bold">PRIMARY</span>' : ''}
                                ${c.is_demo ? '<span class="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono font-bold">DEMO</span>' : ''}
                            </div>
                            <p class="text-[11px] text-[var(--text-muted)] font-mono mt-1 truncate">${safePhone} • <span class="font-sans font-medium text-[var(--text-secondary)]">${safeRel}</span></p>
                        </div>
                    </div>

                    <div class="flex items-center gap-1.5 flex-shrink-0">
                        <a href="tel:${cleanPhone}" title="Direct Phone Call" class="p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500 border border-emerald-500/30 transition active:scale-95 shadow-sm min-w-[44px] min-h-[44px] flex items-center justify-center">
                            <i data-lucide="phone" class="w-4 h-4"></i>
                        </a>
                        <a href="${whatsappUrl}" target="_blank" rel="noopener" title="Send WhatsApp SOS with GPS Link" class="p-2.5 rounded-xl bg-green-500/10 hover:bg-green-500/20 text-green-500 border border-green-500/30 transition active:scale-95 shadow-sm min-w-[44px] min-h-[44px] flex items-center justify-center">
                            <i data-lucide="message-square" class="w-4 h-4"></i>
                        </a>
                        <button data-delete-contact="${safeId}" title="Remove Contact" class="p-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 transition active:scale-95 shadow-sm min-w-[44px] min-h-[44px] flex items-center justify-center">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');

        // Bind delete events
        if (typeof onDeleteContact === 'function') {
            container.querySelectorAll('[data-delete-contact]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-delete-contact');
                    onDeleteContact(id);
                });
            });
        }

        this.refreshIcons();
    }
}
