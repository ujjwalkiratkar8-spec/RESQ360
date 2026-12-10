// ============================================================================
// ResQ360 - Interactive Map Service (mapService.js)
// Leaflet Map, Google Maps Navigation Puck, Tactical Marker Gliding & Safe Popups
// ============================================================================

import { APP_CONFIG, EMERGENCY_CATEGORIES } from './config.js';
import { escapeHtml } from './js/uiRenderer.js';

class MapService {
    constructor() {
        this.map = null;
        this.userMarker = null;
        this.userAccuracyCircle = null;
        this.facilityMarkersLayer = null;
        this.routeLine = null;
        this.trailPolyline = null;
        this.trailGlowPolyline = null;
        this.tileLayer = null;
        this.currentTheme = 'dark';
        this.activeFilter = 'all';
        this.markersData = [];
        this.onLocationChangeCallback = null;
        this.onManualPanCallback = null;
        this.followUser = true;

        // Gliding state
        this.animationFrameId = null;
        this.currentMarkerLat = null;
        this.currentMarkerLng = null;
        this.currentMarkerHeading = 0;
        this.resizeListenerAttached = false;
    }

    // Initialize Leaflet Map
    initMap(containerId = 'map', initialTheme = 'dark') {
        if (typeof L === 'undefined') {
            console.error("Leaflet library is not loaded.");
            return null;
        }

        const container = document.getElementById(containerId);
        if (!container) {
            console.error(`Map container #${containerId} not found in DOM`);
            return null;
        }

        // If map already initialized, invalidate and return
        if (this.map) {
            this.map.invalidateSize();
            return this.map;
        }

        this.currentTheme = initialTheme;
        const defaultCenter = [APP_CONFIG.defaultLocation.lat, APP_CONFIG.defaultLocation.lng];

        // Create Leaflet Map
        this.map = L.map(containerId, {
            center: defaultCenter,
            zoom: 15,
            zoomControl: false,
            preferCanvas: true
        });

        // Add Zoom Control at top-right
        L.control.zoom({ position: 'topright' }).addTo(this.map);

        // Add Base Tile Layer
        this.applyTileLayer(initialTheme);

        // Initialize markers layer group
        this.facilityMarkersLayer = L.layerGroup().addTo(this.map);

        // Multiple invalidateSize passes to guarantee full tile rasterization
        setTimeout(() => {
            if (this.map) this.map.invalidateSize();
        }, 100);
        setTimeout(() => {
            if (this.map) this.map.invalidateSize();
        }, 400);

        if (!this.resizeListenerAttached) {
            this.resizeListenerAttached = true;
            window.addEventListener('resize', () => {
                if (this.map) this.map.invalidateSize();
            });
        }

        // Pause follow user if user manually drags or pans the map
        this.map.on('dragstart', () => {
            if (this.onManualPanCallback) this.onManualPanCallback();
        });

        // Map Click Listener to move user pin
        this.map.on('click', (e) => {
            if (this.onLocationChangeCallback) {
                this.onLocationChangeCallback(e.latlng.lat, e.latlng.lng);
            }
        });

        return this.map;
    }

    onLocationChange(callback) {
        this.onLocationChangeCallback = callback;
    }

    onManualPan(callback) {
        this.onManualPanCallback = callback;
    }

    setFollowUser(enable) {
        this.followUser = !!enable;
        if (this.followUser && this.userMarker && this.map) {
            this.map.panTo(this.userMarker.getLatLng(), { animate: true, duration: 0.5 });
        }
    }

    clearTrail() {
        if (this.trailPolyline && this.map) {
            this.map.removeLayer(this.trailPolyline);
            this.trailPolyline = null;
        }
        if (this.trailGlowPolyline && this.map) {
            this.map.removeLayer(this.trailGlowPolyline);
            this.trailGlowPolyline = null;
        }
    }

    // Apply or swap tile layer dynamically based on theme
    applyTileLayer(themeKey = 'dark') {
        if (!this.map) return;

        if (this.tileLayer) {
            this.map.removeLayer(this.tileLayer);
            this.tileLayer = null;
        }

        const themeConfig = APP_CONFIG.themes[themeKey] || APP_CONFIG.themes.dark;
        const tileUrl = themeConfig.tileUrl || (themeKey === 'light' ? APP_CONFIG.mapTiles.url : APP_CONFIG.mapTiles.darkUrl);

        this.tileLayer = L.tileLayer(tileUrl, {
            maxZoom: 19,
            attribution: APP_CONFIG.mapTiles.attribution,
            subdomains: 'abc'
        }).addTo(this.map);

        this.currentTheme = themeKey;
    }

    // Smoothly glide marker from current coordinate to new coordinate using requestAnimationFrame
    animateMarkerGliding(targetLat, targetLng, targetHeading, isMoving, hasHeading, durationMs = 800) {
        if (!this.userMarker) return;

        if (this.currentMarkerLat === null || this.currentMarkerLng === null) {
            this.currentMarkerLat = targetLat;
            this.currentMarkerLng = targetLng;
            this.currentMarkerHeading = targetHeading || 0;
            if (this.userMarker) this.userMarker.setLatLng([targetLat, targetLng]);
            return;
        }

        // For large location changes (> 500 meters or ~0.005 deg), immediately jump to prevent sluggish camera delays
        const latDiff = Math.abs(targetLat - this.currentMarkerLat);
        const lngDiff = Math.abs(targetLng - this.currentMarkerLng);
        if (latDiff > 0.005 || lngDiff > 0.005) {
            if (this.animationFrameId) {
                cancelAnimationFrame(this.animationFrameId);
                this.animationFrameId = null;
            }
            this.currentMarkerLat = targetLat;
            this.currentMarkerLng = targetLng;
            this.currentMarkerHeading = targetHeading || 0;
            if (this.userMarker) {
                this.userMarker.setLatLng([targetLat, targetLng]);
            }
            if (this.followUser && this.map) {
                this.map.panTo([targetLat, targetLng], { animate: true, duration: 0.5 });
            }
            return;
        }

        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }

        const startLat = this.currentMarkerLat;
        const startLng = this.currentMarkerLng;
        const startHeading = this.currentMarkerHeading;
        const startTime = performance.now();

        // Calculate shortest angular turn (-180 to +180)
        let deltaHeading = (((targetHeading || 0) - startHeading + 180) % 360) - 180;
        if (deltaHeading < -180) deltaHeading += 360;

        const animate = (currentTime) => {
            const elapsed = currentTime - startTime;
            const progress = Math.min(1, elapsed / durationMs);
            const ease = 1 - Math.pow(1 - progress, 3);

            const interpolatedLat = startLat + (targetLat - startLat) * ease;
            const interpolatedLng = startLng + (targetLng - startLng) * ease;
            const interpolatedHeading = (startHeading + deltaHeading * ease + 360) % 360;

            this.currentMarkerLat = interpolatedLat;
            this.currentMarkerLng = interpolatedLng;
            this.currentMarkerHeading = interpolatedHeading;

            if (this.userMarker) {
                this.userMarker.setLatLng([interpolatedLat, interpolatedLng]);
            }

            if (this.followUser && this.map) {
                this.map.panTo([interpolatedLat, interpolatedLng], { animate: false });
            }

            if (progress < 1) {
                this.animationFrameId = requestAnimationFrame(animate);
            } else {
                this.animationFrameId = null;
            }
        };

        this.animationFrameId = requestAnimationFrame(animate);
    }

    // Update user's current GPS position on the map
    updateUserPosition(position, recenter = false) {
        if (!this.map || !position) return;

        const targetLat = parseFloat(position.lat);
        const targetLng = parseFloat(position.lng);
        if (isNaN(targetLat) || isNaN(targetLng)) return;

        const latLng = [targetLat, targetLng];
        const isMoving = !!position.isMoving || (position.speedKmH && position.speedKmH > 1.5);
        const hasHeading = position.heading !== null && position.heading !== undefined;
        const heading = hasHeading ? Math.round(position.heading) : 0;

        const createGoogleMapsPuckHtml = () => `
            <div class="gmaps-beam-cone" style="transform: rotate(${heading}deg); display: ${isMoving ? 'block' : 'none'};"></div>
            <div class="gmaps-halo-ring"></div>
            <div class="gmaps-puck-body" style="transform: rotate(${isMoving ? heading : 0}deg);">
                ${isMoving ? `
                    <div class="gmaps-chevron">
                        <svg viewBox="0 0 24 24" width="32" height="32" style="filter: drop-shadow(0 3px 6px rgba(0,0,0,0.45));">
                            <path d="M12 2L3 21L12 17L21 21L12 2Z" fill="#1a73e8" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"/>
                        </svg>
                    </div>
                ` : `
                    <div class="gmaps-dot">
                        <div class="gmaps-dot-inner"></div>
                    </div>
                `}
            </div>
        `;

        const userIcon = L.divIcon({
            className: 'custom-user-marker-container',
            html: createGoogleMapsPuckHtml(),
            iconSize: [60, 60],
            iconAnchor: [30, 30]
        });

        const safeAddress = escapeHtml(position.address || 'Locating address...');

        if (this.userMarker) {
            this.userMarker.setIcon(userIcon);
            if (recenter) {
                if (this.animationFrameId) {
                    cancelAnimationFrame(this.animationFrameId);
                    this.animationFrameId = null;
                }
                this.currentMarkerLat = targetLat;
                this.currentMarkerLng = targetLng;
                this.currentMarkerHeading = heading;
                this.userMarker.setLatLng(latLng);
                this.map.setView(latLng, Math.max(this.map.getZoom(), 15), { animate: true });
            } else {
                this.animateMarkerGliding(targetLat, targetLng, heading, isMoving, hasHeading, 800);
            }
        } else {
            this.currentMarkerLat = targetLat;
            this.currentMarkerLng = targetLng;
            this.currentMarkerHeading = heading;

            this.userMarker = L.marker(latLng, { 
                icon: userIcon, 
                zIndexOffset: 10000,
                draggable: true 
            }).addTo(this.map);

            this.userMarker.on('dragend', (e) => {
                const newLatLng = e.target.getLatLng();
                this.currentMarkerLat = newLatLng.lat;
                this.currentMarkerLng = newLatLng.lng;
                if (this.onLocationChangeCallback) {
                    this.onLocationChangeCallback(newLatLng.lat, newLatLng.lng);
                }
            });

            this.userMarker.bindPopup(`
                <div class="p-2 font-sans">
                    <div class="font-bold text-sm flex items-center gap-1.5 text-blue-500">
                        <span>📍</span> Live User Emergency Pin
                    </div>
                    <p class="text-xs text-slate-400 mt-1">${safeAddress}</p>
                    <p class="text-[10px] text-emerald-400 mt-1 font-mono font-bold">💡 Drag this pin or click map to move</p>
                </div>
            `);

            if (recenter) {
                this.map.setView(latLng, 15, { animate: true });
            }
        }

        // Render Movement Breadcrumb Trail
        if (position.movementTrail && position.movementTrail.length > 1) {
            const trailCoords = position.movementTrail;
            
            if (!this.trailGlowPolyline) {
                this.trailGlowPolyline = L.polyline(trailCoords, {
                    color: '#06b6d4',
                    weight: 8,
                    opacity: 0.28,
                    lineCap: 'round',
                    lineJoin: 'round'
                }).addTo(this.map);
            } else {
                this.trailGlowPolyline.setLatLngs(trailCoords);
            }

            if (!this.trailPolyline) {
                this.trailPolyline = L.polyline(trailCoords, {
                    color: '#0284c7',
                    weight: 4,
                    opacity: 0.9,
                    dashArray: '8, 8',
                    lineCap: 'round',
                    lineJoin: 'round'
                }).addTo(this.map);
            } else {
                this.trailPolyline.setLatLngs(trailCoords);
            }
        }

        // Draw Accuracy Circle
        if (position.accuracy && position.accuracy > 20) {
            if (this.userAccuracyCircle) {
                this.userAccuracyCircle.setLatLng(latLng);
                this.userAccuracyCircle.setRadius(position.accuracy);
            } else {
                this.userAccuracyCircle = L.circle(latLng, {
                    radius: position.accuracy,
                    color: '#1a73e8',
                    fillColor: '#1a73e8',
                    fillOpacity: 0.08,
                    weight: 1
                }).addTo(this.map);
            }
        } else if (this.userAccuracyCircle) {
            this.map.removeLayer(this.userAccuracyCircle);
            this.userAccuracyCircle = null;
        }

        if (recenter) {
            this.map.setView(latLng, 15, { animate: true });
        }
    }

    // Render emergency facility markers (Police, Fire, Hospitals)
    renderFacilities(facilities) {
        if (!this.map || !this.facilityMarkersLayer) return;

        this.facilityMarkersLayer.clearLayers();
        this.markersData = [];

        const allItems = [
            ...(facilities.police || []).map(f => ({ ...f, category: 'police' })),
            ...(facilities.fire || []).map(f => ({ ...f, category: 'fire' })),
            ...(facilities.medical || []).map(f => ({ ...f, category: 'medical' }))
        ];

        allItems.forEach(item => {
            if (this.activeFilter !== 'all' && this.activeFilter !== item.category) {
                return;
            }

            const marker = this.createFacilityMarker(item);
            if (marker) {
                this.facilityMarkersLayer.addLayer(marker);
                this.markersData.push({ item, marker });
            }
        });
    }

    getFacilitySvgIcon(category) {
        if (category === 'police') {
            return `
                <svg viewBox="0 0 24 24" class="w-6 h-6 text-white" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="#1e40af" stroke="#ffffff"/>
                    <path d="M12 8l1.3 2.6 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4L12 8z" fill="#fbbf24" stroke="#f59e0b" stroke-width="0.8"/>
                </svg>
            `;
        } else if (category === 'fire') {
            return `
                <svg viewBox="0 0 24 24" class="w-6 h-6 text-white" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" fill="#ea580c" stroke="#ffffff"/>
                </svg>
            `;
        } else {
            return `
                <svg viewBox="0 0 24 24" class="w-6 h-6 text-white" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="#be123c" stroke="#ffffff"/>
                    <rect x="10" y="8" width="4" height="8" rx="1" fill="#ffffff"/>
                    <rect x="8" y="10" width="8" height="4" rx="1" fill="#ffffff"/>
                </svg>
            `;
        }
    }

    // Creates an interactive Leaflet marker with XSS-sanitized popup
    createFacilityMarker(item) {
        const cat = EMERGENCY_CATEGORIES[item.category.toUpperCase()];
        if (!cat) return null;

        const customIcon = L.divIcon({
            className: `custom-facility-pin-container marker-${item.category}`,
            html: `
                <div class="facility-marker-pin ${item.category}" title="${escapeHtml(item.name || cat.name)}">
                    <div class="facility-marker-pulse"></div>
                    <div class="facility-marker-icon-box flex items-center justify-center">
                        ${this.getFacilitySvgIcon(item.category)}
                    </div>
                    <div class="facility-marker-arrow"></div>
                </div>
            `,
            iconSize: [44, 50],
            iconAnchor: [22, 48],
            popupAnchor: [0, -44]
        });

        const marker = L.marker([item.lat, item.lng], { icon: customIcon });

        const phone = item.phone || cat.defaultHotline;
        const cleanPhone = phone.replace(/[^0-9+]/g, '');
        const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(item.lat)},${encodeURIComponent(item.lng)}`;

        const safeName = escapeHtml(item.name || 'Emergency Facility');
        const safeAddress = escapeHtml(item.address || 'Nearby Area');
        const safeDistance = escapeHtml(item.distanceFormatted || 'Nearby');
        const safeCatName = escapeHtml(cat.name);
        const safePhone = escapeHtml(phone);

        const popupContent = `
            <div class="p-3 text-slate-100 font-sans max-w-[280px]">
                <div class="flex items-center gap-2 mb-2">
                    <span class="text-2xl">${cat.icon}</span>
                    <div>
                        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">${safeCatName}</span>
                        <h3 class="font-black text-sm text-white leading-tight">${safeName}</h3>
                    </div>
                </div>

                <div class="flex items-center gap-2 mb-2 text-xs">
                    <span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-bold text-[11px] border border-emerald-500/40">
                        ⚡ ${safeDistance} away
                    </span>
                </div>

                <p class="text-xs opacity-75 mb-3 flex items-start gap-1">
                    <span>📍</span> <span>${safeAddress}</span>
                </p>

                <div class="grid grid-cols-2 gap-2 pt-2 border-t border-slate-700/20">
                    <a href="tel:${cleanPhone}" 
                       class="flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow transition active:scale-95 text-center min-h-[44px]">
                        <span>📞</span> Call (${safePhone})
                    </a>
                    <a href="${directionsUrl}" target="_blank" rel="noopener"
                       class="flex items-center justify-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow transition active:scale-95 text-center min-h-[44px]">
                        <span>🧭</span> Navigate
                    </a>
                </div>
            </div>
        `;

        marker.bindPopup(popupContent, {
            maxWidth: 320,
            className: 'custom-leaflet-popup'
        });

        return marker;
    }

    // Filter displayed markers by category
    setFilter(category = 'all', facilities = null) {
        this.activeFilter = category;
        if (facilities) {
            this.renderFacilities(facilities);
        }
    }

    // Highlight and draw a route line to the nearest facility
    highlightRouteTo(userPos, facility) {
        if (!this.map || !userPos || !facility) return;

        if (this.routeLine) {
            this.map.removeLayer(this.routeLine);
            this.routeLine = null;
        }

        const latLngs = [
            [userPos.lat, userPos.lng],
            [facility.lat, facility.lng]
        ];

        this.routeLine = L.polyline(latLngs, {
            color: '#ef4444',
            weight: 4,
            dashArray: '10, 10',
            opacity: 0.9,
            lineCap: 'round'
        }).addTo(this.map);

        this.map.fitBounds(L.latLngBounds(latLngs), { padding: [60, 60], maxZoom: 16 });
    }

    // Remove active tactical route line
    clearRoute() {
        if (this.routeLine && this.map) {
            this.map.removeLayer(this.routeLine);
            this.routeLine = null;
        }
    }

    // Recenter map on user coordinate
    recenterUser(position) {
        if (!this.map || !position) return;
        const lat = parseFloat(position.lat);
        const lng = parseFloat(position.lng);
        if (!isNaN(lat) && !isNaN(lng)) {
            this.map.setView([lat, lng], 16, { animate: true, duration: 0.8 });
        }
    }
}

export const mapService = new MapService();
