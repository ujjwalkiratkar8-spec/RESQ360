// ============================================================================
// ResQ360 - Emergency Engine (emergencyEngine.js)
// Geolocation, Overpass API, Race-Condition-Free Discovery & Tactical SOS Engine
// ============================================================================

import { APP_CONFIG, EMERGENCY_CATEGORIES } from './config.js';
import { supabaseService } from './supabaseClient.js';

function safeFetchWithTimeout(url, options = {}, timeoutMs = 4000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    const fetchOptions = {
        ...options,
        signal: controller ? controller.signal : undefined
    };

    return fetch(url, fetchOptions)
        .then(res => {
            if (timer) clearTimeout(timer);
            return res;
        })
        .catch(err => {
            if (timer) clearTimeout(timer);
            return null;
        });
}

class EmergencyEngine {
    constructor() {
        this.currentPosition = null; // { lat, lng, accuracy, address, timestamp }
        this.watchId = null;
        this.nearbyFacilities = {
            police: [],
            fire: [],
            medical: []
        };
        this.isFetchingNearby = false;
        this.searchRadius = APP_CONFIG.defaultSearchRadiusMeters;
        
        // Web Audio Nodes & Siren State
        this.audioContext = null;
        this.sirenOscillator = null;
        this.sirenGainNode = null;
        this.sirenInterval = null;
        this.isSirenPlaying = false;
        this.sharedBeepContext = null;

        this.activeSOSCountdown = null;
        this.isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        
        // Movement Tracking & Telemetry State
        this.movementTrail = []; // Array of [lat, lng]
        this.movementHistory = []; // Detailed telemetry frames: { lat, lng, timestamp, speedKmH }
        this.totalDistanceMeters = 0;
        this.currentSpeedKmH = 0;
        this.currentHeading = null;
        this.currentHeadingCardinal = 'N';
        this.motionState = 'Stationary';
        this.isMoving = false;
        this.isSimulationActive = false;
        this.simulationTimer = null;
        this.lastRecordedLat = null;
        this.lastRecordedLng = null;
        this.lastRecordedTime = null;
        this.lastFacilityFetchPos = null;
        this.lastGeocodePos = null;

        // Overpass Request Concurrency & Debounce Control
        this.overpassAbortController = null;
        this.overpassDebounceTimer = null;

        this.listeners = {
            location: [],
            facilities: [],
            sosState: [],
            network: []
        };

        // Initialize Network Status Listeners
        this.initNetworkListeners();
    }

    initNetworkListeners() {
        if (typeof window !== 'undefined') {
            window.addEventListener('online', () => {
                console.log('[ResQ360 Engine] Network connection restored (Online Dispatch Active)');
                this.isOnline = true;
                this.notifyNetworkState(true);
                if (this.currentPosition) {
                    this.fetchNearbyEmergencyServices(this.currentPosition.lat, this.currentPosition.lng);
                }
            });

            window.addEventListener('offline', () => {
                console.log('[ResQ360 Engine] Offline Lifeline Mode Activated (Satellite GPS + Cellular Voice/SMS)');
                this.isOnline = false;
                this.notifyNetworkState(false);
                if (this.currentPosition) {
                    this.fetchNearbyEmergencyServices(this.currentPosition.lat, this.currentPosition.lng);
                }
            });

            // Clean up resources when page is unloaded or hidden
            window.addEventListener('pagehide', () => {
                this.stopLocationWatch();
                this.stopSiren();
            });
        }
    }

    // =========================================================================
    // EVENT LISTENERS & NOTIFICATIONS (DEDUPLICATED WITH UNSUBSCRIBE)
    // =========================================================================

    onNetworkStateChange(callback) {
        if (typeof callback !== 'function') return () => {};
        if (!this.listeners.network.includes(callback)) {
            this.listeners.network.push(callback);
        }
        return () => {
            this.listeners.network = this.listeners.network.filter(cb => cb !== callback);
        };
    }

    notifyNetworkState(isOnline) {
        this.listeners.network.forEach(cb => {
            try { cb(isOnline); } catch (e) { console.warn('Network listener error:', e); }
        });
    }

    onLocationChange(callback) {
        if (typeof callback !== 'function') return () => {};
        if (!this.listeners.location.includes(callback)) {
            this.listeners.location.push(callback);
        }
        return () => {
            this.listeners.location = this.listeners.location.filter(cb => cb !== callback);
        };
    }

    onFacilitiesChange(callback) {
        if (typeof callback !== 'function') return () => {};
        if (!this.listeners.facilities.includes(callback)) {
            this.listeners.facilities.push(callback);
        }
        return () => {
            this.listeners.facilities = this.listeners.facilities.filter(cb => cb !== callback);
        };
    }

    onSOSStateChange(callback) {
        if (typeof callback !== 'function') return () => {};
        if (!this.listeners.sosState.includes(callback)) {
            this.listeners.sosState.push(callback);
        }
        return () => {
            this.listeners.sosState = this.listeners.sosState.filter(cb => cb !== callback);
        };
    }

    notifyLocation(pos) {
        this.listeners.location.forEach(cb => {
            try { cb(pos); } catch (e) { console.warn('Location listener error:', e); }
        });
    }

    notifyFacilities(facilities) {
        this.listeners.facilities.forEach(cb => {
            try { cb(facilities); } catch (e) { console.warn('Facilities listener error:', e); }
        });
    }

    notifySOSState(state) {
        this.listeners.sosState.forEach(cb => {
            try { cb(state); } catch (e) { console.warn('SOS listener error:', e); }
        });
    }

    // =========================================================================
    // GEOLOCATION, IP FALLBACK & REVERSE GEOCODING
    // =========================================================================

    /**
     * Attempts browser HTML5 geolocation with a robust timeout wrapper
     */
    tryGetBrowserPosition(options, jsTimeoutMs = 6000) {
        if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
        return new Promise((resolve) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve(null);
                }
            }, jsTimeoutMs);

            try {
                navigator.geolocation.getCurrentPosition(
                    (position) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            resolve({
                                lat: position.coords.latitude,
                                lng: position.coords.longitude,
                                accuracy: Math.round(position.coords.accuracy || 10),
                                timestamp: position.timestamp || Date.now(),
                                source: 'gps'
                            });
                        }
                    },
                    (error) => {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            console.warn(`Browser geolocation attempt (${options.enableHighAccuracy ? 'High Accuracy' : 'Standard'}) failed:`, error.message);
                            resolve(null);
                        }
                    },
                    options
                );
            } catch (err) {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(null);
                }
            }
        });
    }

    /**
     * Fallback to live IP-based Geolocation if GPS is blocked, unavailable, or timed out
     */
    async getIPLocation() {
        try {
            const localRes = await safeFetchWithTimeout('/api/ip-location', {}, 2000);
            if (localRes && localRes.ok) {
                const data = await localRes.json();
                if (data && data.success && data.lat && data.lng) {
                    return {
                        lat: parseFloat(data.lat),
                        lng: parseFloat(data.lng),
                        accuracy: 2500,
                        address: [data.city, data.country].filter(Boolean).join(', ') || "Your City",
                        timestamp: Date.now(),
                        source: 'ip'
                    };
                }
            }
        } catch {
            // continue to public endpoints
        }

        const endpoints = [
            {
                url: "https://ipwho.is/",
                parse: (d) => d && d.success && {
                    lat: parseFloat(d.latitude),
                    lng: parseFloat(d.longitude),
                    address: [d.city, d.region, d.country].filter(Boolean).join(', ')
                }
            },
            {
                url: "https://api.bigdatacloud.net/data/reverse-geocode-client",
                parse: (d) => d && d.latitude && {
                    lat: parseFloat(d.latitude),
                    lng: parseFloat(d.longitude),
                    address: [d.city || d.locality, d.principalSubdivision, d.countryName].filter(Boolean).join(', ')
                }
            },
            {
                url: "https://get.geojs.io/v1/ip/geo.json",
                parse: (d) => d && d.latitude && {
                    lat: parseFloat(d.latitude),
                    lng: parseFloat(d.longitude),
                    address: [d.city, d.region, d.country].filter(Boolean).join(', ')
                }
            }
        ];

        for (const ep of endpoints) {
            try {
                const response = await safeFetchWithTimeout(ep.url, { 
                    headers: { 'Accept': 'application/json' }
                }, 2000);
                if (response && response.ok) {
                    const data = await response.json();
                    const parsed = ep.parse(data);
                    if (parsed && !isNaN(parsed.lat) && !isNaN(parsed.lng) && parsed.lat !== 0 && parsed.lng !== 0) {
                        return {
                            lat: parsed.lat,
                            lng: parsed.lng,
                            accuracy: 2500,
                            address: parsed.address || "Your City / Region",
                            timestamp: Date.now(),
                            source: 'ip'
                        };
                    }
                }
            } catch {
                // Try next endpoint
            }
        }
        return null;
    }

    /**
     * Multi-tier Geolocation Request
     */
    async requestCurrentLocation() {
        const ipPromise = this.getIPLocation().catch(() => null);

        // Tier 1: High Accuracy GPS (smartphone satellite lock)
        let pos = await this.tryGetBrowserPosition({ enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }, 5500);

        // Tier 2: Standard Geolocation (fast Wi-Fi/cell triangulation)
        if (!pos) {
            pos = await this.tryGetBrowserPosition({ enableHighAccuracy: false, timeout: 3500, maximumAge: 300000 }, 4000);
        }

        // Tier 3: IP Geolocation
        if (!pos) {
            console.log("[ResQ360] Browser GPS unavailable. Using live network location...");
            const ipPos = await ipPromise;
            if (ipPos) {
                pos = {
                    ...ipPos,
                    isIPLocation: true,
                    isFallback: false
                };
            }
        }

        // Tier 4: Default city (Nagpur, Maharashtra)
        if (!pos) {
            pos = {
                ...APP_CONFIG.defaultLocation,
                accuracy: 5000,
                timestamp: Date.now(),
                isFallback: true,
                source: 'default'
            };
        }

        this.currentPosition = pos;
        this.notifyLocation(pos);

        // Reverse geocode in background
        this.reverseGeocode(pos.lat, pos.lng).then(address => {
            if (address && this.currentPosition) {
                this.currentPosition.address = address;
                this.notifyLocation(this.currentPosition);
            }
        }).catch(() => {});

        this.fetchNearbyEmergencyServices(pos.lat, pos.lng);
        return pos;
    }

    async setManualLocation(lat, lng, address = null) {
        const locationData = {
            lat: parseFloat(lat),
            lng: parseFloat(lng),
            accuracy: 10,
            address: address || "Locating address...",
            timestamp: Date.now(),
            isManual: true,
            isFallback: false,
            source: 'manual'
        };

        this.currentPosition = locationData;
        this.notifyLocation(locationData);

        if (!address) {
            this.reverseGeocode(lat, lng).then(addr => {
                if (addr && this.currentPosition) {
                    this.currentPosition.address = addr;
                    this.notifyLocation(this.currentPosition);
                }
            }).catch(() => {});
        }

        await this.fetchNearbyEmergencyServices(lat, lng);
        return locationData;
    }

    async searchLocation(query) {
        if (!query || !query.trim()) return [];
        try {
            const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query.trim())}&limit=5`;
            const res = await fetch(url, {
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'ResQ360-Emergency-App/2.0'
                }
            });
            if (!res.ok) return [];
            const data = await res.json();
            return data.map(item => ({
                name: item.display_name,
                lat: parseFloat(item.lat),
                lng: parseFloat(item.lon),
                type: item.type
            }));
        } catch (err) {
            console.warn("Search location error:", err);
            return [];
        }
    }

    calculateBearing(lat1, lon1, lat2, lon2) {
        const toRad = deg => (deg * Math.PI) / 180;
        const toDeg = rad => (rad * 180) / Math.PI;
        const phi1 = toRad(lat1);
        const phi2 = toRad(lat2);
        const deltaLambda = toRad(lon2 - lon1);
        const y = Math.sin(deltaLambda) * Math.cos(phi2);
        const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
        const theta = Math.atan2(y, x);
        return (toDeg(theta) + 360) % 360;
    }

    getCardinalDirection(degrees) {
        if (degrees === null || degrees === undefined || isNaN(degrees)) return 'N';
        const directions = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
        const index = Math.round(degrees / 22.5) % 16;
        return directions[index];
    }

    determineMotionState(speedKmH) {
        if (speedKmH < 1.5) return 'Stationary';
        if (speedKmH <= 7.0) return 'Walking';
        if (speedKmH <= 25.0) return 'Running / Cycling';
        return 'In Vehicle';
    }

    processMovementUpdate(lat, lng, accuracy = 10, rawSpeed = null, rawHeading = null, timestamp = Date.now(), isGPS = true) {
        lat = parseFloat(lat);
        lng = parseFloat(lng);
        timestamp = timestamp || Date.now();

        let stepDistanceMeters = 0;
        let heading = this.currentHeading;

        if (this.lastRecordedLat !== null && this.lastRecordedLng !== null) {
            const distKm = this.calculateDistance(this.lastRecordedLat, this.lastRecordedLng, lat, lng);
            stepDistanceMeters = distKm * 1000;
        }

        if (rawHeading !== null && rawHeading !== undefined && !isNaN(rawHeading) && rawHeading >= 0) {
            heading = Math.round(rawHeading);
        } else if (this.lastRecordedLat !== null && stepDistanceMeters >= 1.2) {
            heading = Math.round(this.calculateBearing(this.lastRecordedLat, this.lastRecordedLng, lat, lng));
        }

        let speedKmH = 0;
        if (rawSpeed !== null && rawSpeed !== undefined && !isNaN(rawSpeed) && rawSpeed >= 0) {
            speedKmH = Math.round(rawSpeed * 3.6 * 10) / 10;
        } else if (this.lastRecordedTime && stepDistanceMeters >= 1.0) {
            const timeDeltaSec = Math.max(0.5, (timestamp - this.lastRecordedTime) / 1000);
            const calculatedKmh = (stepDistanceMeters / timeDeltaSec) * 3.6;
            speedKmH = Math.round(Math.min(160, calculatedKmh) * 10) / 10;
        }

        if (stepDistanceMeters >= 1.0 && stepDistanceMeters < 5000) {
            this.totalDistanceMeters += stepDistanceMeters;
        }

        if (this.movementTrail.length === 0 || stepDistanceMeters >= 1.5) {
            this.movementTrail.push([lat, lng]);
            if (this.movementTrail.length > 500) {
                this.movementTrail.shift();
            }

            // Record movement history frame for richer SOS broadcasts
            this.movementHistory.push({
                lat,
                lng,
                timestamp,
                speedKmH
            });
            if (this.movementHistory.length > 20) {
                this.movementHistory.shift();
            }

            this.lastRecordedLat = lat;
            this.lastRecordedLng = lng;
            this.lastRecordedTime = timestamp;
        }

        const isMoving = speedKmH >= 1.5;
        const motionState = this.determineMotionState(speedKmH);
        const headingCardinal = this.getCardinalDirection(heading);

        this.currentHeading = heading;
        this.currentHeadingCardinal = headingCardinal;
        this.currentSpeedKmH = speedKmH;
        this.motionState = motionState;
        this.isMoving = isMoving;

        this.currentPosition = {
            ...(this.currentPosition || {}),
            lat,
            lng,
            accuracy,
            speedKmH,
            heading,
            headingCardinal,
            motionState,
            totalDistanceMeters: Math.round(this.totalDistanceMeters),
            movementTrail: [...this.movementTrail],
            isMoving,
            timestamp,
            isFallback: false,
            source: isGPS ? 'gps' : 'manual'
        };

        if (!this.lastGeocodePos || 
            this.calculateDistance(lat, lng, this.lastGeocodePos.lat, this.lastGeocodePos.lng) > 0.3 || 
            !this.currentPosition.address) {
            this.lastGeocodePos = { lat, lng };
            this.reverseGeocode(lat, lng).then(address => {
                if (address && this.currentPosition) {
                    this.currentPosition.address = address;
                    this.notifyLocation(this.currentPosition);
                }
            }).catch(() => {});
        }

        this.notifyLocation(this.currentPosition);
        return this.currentPosition;
    }

    clearMovementTrail() {
        this.movementTrail = [];
        this.movementHistory = [];
        this.totalDistanceMeters = 0;
        this.currentSpeedKmH = 0;
        this.isMoving = false;
        this.motionState = 'Stationary';
        this.lastRecordedLat = this.currentPosition?.lat || null;
        this.lastRecordedLng = this.currentPosition?.lng || null;
        this.lastRecordedTime = Date.now();

        if (this.currentPosition) {
            if (this.lastRecordedLat && this.lastRecordedLng) {
                this.movementTrail = [[this.lastRecordedLat, this.lastRecordedLng]];
            }
            this.currentPosition.movementTrail = [...this.movementTrail];
            this.currentPosition.totalDistanceMeters = 0;
            this.currentPosition.speedKmH = 0;
            this.currentPosition.isMoving = false;
            this.currentPosition.motionState = 'Stationary';
            this.notifyLocation(this.currentPosition);
        }
    }

    startMovementSimulation(mode = 'walk') {
        if (this.simulationTimer) clearInterval(this.simulationTimer);

        this.isSimulationActive = true;
        const startLat = this.currentPosition?.lat || APP_CONFIG.defaultLocation.lat;
        const startLng = this.currentPosition?.lng || APP_CONFIG.defaultLocation.lng;
        
        let simLat = startLat;
        let simLng = startLng;
        let angle = Math.random() * Math.PI * 2;
        let stepSpeed = mode === 'walk' ? 5.2 : 45.0; // km/h
        
        const mps = stepSpeed / 3.6;
        const intervalSec = 1.0;
        const stepDistMeters = mps * intervalSec;
        
        const dLatPerMeter = 1 / 111320;
        const dLngPerMeter = 1 / (111320 * Math.cos(simLat * Math.PI / 180));

        this.processMovementUpdate(simLat, simLng, 5, stepSpeed / 3.6, (angle * 180 / Math.PI + 90) % 360, Date.now(), true);

        this.simulationTimer = setInterval(() => {
            if (!this.isSimulationActive) {
                clearInterval(this.simulationTimer);
                return;
            }

            angle += (Math.random() - 0.5) * 0.35;
            const headingDeg = (angle * 180 / Math.PI + 360) % 360;

            simLat += Math.cos(angle) * stepDistMeters * dLatPerMeter;
            simLng += Math.sin(angle) * stepDistMeters * dLngPerMeter;

            const variation = (Math.random() - 0.5) * 2;
            const currentSpeed = Math.max(2, stepSpeed + variation);

            this.processMovementUpdate(
                simLat,
                simLng,
                5,
                currentSpeed / 3.6,
                headingDeg,
                Date.now(),
                true
            );
        }, intervalSec * 1000);
    }

    stopMovementSimulation() {
        this.isSimulationActive = false;
        if (this.simulationTimer) {
            clearInterval(this.simulationTimer);
            this.simulationTimer = null;
        }
        if (this.currentPosition) {
            this.currentPosition.speedKmH = 0;
            this.currentPosition.isMoving = false;
            this.currentPosition.motionState = 'Stationary';
            this.notifyLocation(this.currentPosition);
        }
    }

    startLocationWatch() {
        if (!navigator.geolocation || this.watchId !== null) return;

        this.watchId = navigator.geolocation.watchPosition(
            (position) => {
                if (this.isSimulationActive) return;

                const lat = position.coords.latitude;
                const lng = position.coords.longitude;
                const accuracy = Math.round(position.coords.accuracy || 10);
                const rawSpeed = position.coords.speed;
                const rawHeading = position.coords.heading;
                const timestamp = position.timestamp || Date.now();

                this.processMovementUpdate(lat, lng, accuracy, rawSpeed, rawHeading, timestamp, true);

                if (!this.lastFacilityFetchPos || 
                    this.calculateDistance(lat, lng, this.lastFacilityFetchPos.lat, this.lastFacilityFetchPos.lng) > 0.3) {
                    this.lastFacilityFetchPos = { lat, lng };
                    this.fetchNearbyEmergencyServices(lat, lng);
                }
            },
            (error) => console.warn("Watch position error:", error),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
        );
    }

    stopLocationWatch() {
        if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
            navigator.geolocation.clearWatch(this.watchId);
            this.watchId = null;
        }
    }

    calculateDistance(lat1, lon1, lat2, lon2) {
        const R = 6371; // Earth's radius in km
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = 
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return Math.round((R * c) * 100) / 100;
    }

    formatDistance(distKm) {
        if (distKm < 1) {
            return `${Math.round(distKm * 1000)} m`;
        }
        return `${distKm.toFixed(1)} km`;
    }

    // =========================================================================
    // NEARBY EMERGENCY SERVICES DISCOVERY (RACE-CONDITION-FREE OVERPASS QUERY)
    // =========================================================================

    fetchNearbyEmergencyServices(latitude = null, longitude = null) {
        const lat = latitude || this.currentPosition?.lat || APP_CONFIG.defaultLocation.lat;
        const lng = longitude || this.currentPosition?.lng || APP_CONFIG.defaultLocation.lng;
        const radius = this.searchRadius;

        const categorized = {
            police: [],
            fire: [],
            medical: []
        };

        // Instant local offline directory population
        this.ensureFallbackFacilities(categorized, lat, lng);
        this.nearbyFacilities = categorized;
        this.notifyFacilities({ loading: false, facilities: categorized });

        // Cancel previous pending Overpass request to prevent stale overwrite race condition
        if (this.overpassAbortController) {
            this.overpassAbortController.abort();
            this.overpassAbortController = null;
        }

        // Debounce Overpass API calls (350ms) to avoid request flooding when user pans/drags map
        if (this.overpassDebounceTimer) {
            clearTimeout(this.overpassDebounceTimer);
        }

        if (!this.isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
            return;
        }

        this.overpassDebounceTimer = setTimeout(async () => {
            const controller = new AbortController();
            this.overpassAbortController = controller;

            const query = `
                [out:json][timeout:10];
                (
                    node["amenity"="police"](around:${radius},${lat},${lng});
                    way["amenity"="police"](around:${radius},${lat},${lng});
                    node["amenity"="fire_station"](around:${radius},${lat},${lng});
                    way["amenity"="fire_station"](around:${radius},${lat},${lng});
                    node["amenity"~"hospital|clinic"](around:${radius},${lat},${lng});
                    way["amenity"~"hospital|clinic"](around:${radius},${lat},${lng});
                );
                out center body;
            `;

            let fetchedData = null;
            for (const endpoint of APP_CONFIG.overpassEndpoints.slice(0, 2)) {
                if (controller.signal.aborted) return;
                try {
                    const response = await fetch(endpoint, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: `data=${encodeURIComponent(query)}`,
                        signal: controller.signal
                    });

                    if (response && response.ok) {
                        fetchedData = await response.json();
                        break;
                    }
                } catch (err) {
                    if (err.name === 'AbortError') return;
                    // continue to next endpoint
                }
            }

            if (controller.signal.aborted) return;

            if (fetchedData && fetchedData.elements && fetchedData.elements.length > 0) {
                const osmCategorized = { police: [], fire: [], medical: [] };
                fetchedData.elements.forEach(el => {
                    const itemLat = el.lat || el.center?.lat;
                    const itemLng = el.lon || el.center?.lon;
                    if (!itemLat || !itemLng) return;

                    const tags = el.tags || {};
                    let cat = null;
                    if (tags.amenity === 'police') cat = 'police';
                    else if (tags.amenity === 'fire_station') cat = 'fire';
                    else if (tags.amenity === 'hospital' || tags.amenity === 'clinic') cat = 'medical';
                    if (!cat) return;

                    const dist = this.calculateDistance(lat, lng, itemLat, itemLng);
                    const defaultName = cat === 'police' ? 'Police Station' : cat === 'fire' ? 'Fire Station' : 'Hospital / Clinic';
                    const name = tags.name || tags['name:en'] || defaultName;
                    const phone = tags.phone || tags['contact:phone'] || tags.emergency_phone || null;
                    const street = tags['addr:street'] ? `${tags['addr:street']}, ${tags['addr:city'] || ''}` : null;

                    osmCategorized[cat].push({
                        id: `osm-${el.type}-${el.id}`,
                        name,
                        lat: itemLat,
                        lng: itemLng,
                        distanceKm: dist,
                        distanceFormatted: this.formatDistance(dist),
                        phone,
                        address: street || tags['addr:full'] || 'Local Area',
                        source: 'osm'
                    });
                });

                ['police', 'fire', 'medical'].forEach(c => {
                    if (osmCategorized[c].length > 0) {
                        osmCategorized[c].sort((a, b) => a.distanceKm - b.distanceKm);
                        categorized[c] = osmCategorized[c].slice(0, 15);
                    }
                });

                this.ensureFallbackFacilities(categorized, lat, lng);
                this.nearbyFacilities = categorized;
                this.notifyFacilities({ loading: false, facilities: categorized });
            }

            if (this.overpassAbortController === controller) {
                this.overpassAbortController = null;
            }
        }, 350);
    }

    ensureFallbackFacilities(categorized, lat, lng) {
        ['police', 'fire', 'medical'].forEach(type => {
            const list = (APP_CONFIG.allNagpurFacilities && APP_CONFIG.allNagpurFacilities[type]) || (APP_CONFIG.offlineEmergencyDirectory && APP_CONFIG.offlineEmergencyDirectory[type]) || [];
            if (categorized[type].length === 0 && list.length > 0) {
                categorized[type] = list.map((f, i) => {
                    const facilityLat = f.lat || (lat + (0.005 * (i + 1)));
                    const facilityLng = f.lng || (lng + (0.005 * (i + 1)));
                    const distKm = this.calculateDistance(lat, lng, facilityLat, facilityLng);
                    return {
                        id: f.id || `nagpur-${type}-${i}`,
                        name: f.name,
                        lat: facilityLat,
                        lng: facilityLng,
                        distanceKm: distKm,
                        distanceFormatted: this.formatDistance(distKm),
                        phone: f.phone || "112",
                        address: f.address || f.role || "Nagpur, Maharashtra",
                        source: 'verified_nagpur'
                    };
                }).sort((a, b) => a.distanceKm - b.distanceKm);
            }
        });
    }

    getNearestFacility(categoryKey) {
        const list = this.nearbyFacilities[categoryKey] || [];
        if (list.length === 0) return null;
        return [...list].sort((a, b) => a.distanceKm - b.distanceKm)[0];
    }

    async reverseGeocode(lat, lng) {
        if (!this.isOnline) return null;
        try {
            const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
            const res = await safeFetchWithTimeout(url, {
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'ResQ360-Emergency-App/2.0'
                }
            }, 3000);
            if (res && res.ok) {
                const data = await res.json();
                return data.display_name;
            }
        } catch {
            // ignore
        }
        return null;
    }

    setSearchRadius(radiusMeters) {
        this.searchRadius = radiusMeters;
        if (this.currentPosition) {
            this.fetchNearbyEmergencyServices(this.currentPosition.lat, this.currentPosition.lng);
        }
    }

    // =========================================================================
    // EMERGENCY AUDIO SIREN (WEB AUDIO API - LEAK-FREE CLEANUP)
    // =========================================================================

    startSiren() {
        if (this.isSirenPlaying) return;

        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;

            this.audioContext = new AudioCtx();
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume().catch(() => {});
            }

            const osc = this.audioContext.createOscillator();
            const gain = this.audioContext.createGain();

            osc.type = 'sawtooth';
            gain.gain.value = 0.3;

            const now = this.audioContext.currentTime;
            osc.frequency.setValueAtTime(600, now);
            osc.frequency.linearRampToValueAtTime(1100, now + 0.4);
            osc.frequency.linearRampToValueAtTime(600, now + 0.8);

            let toggle = false;
            this.sirenInterval = setInterval(() => {
                if (!this.audioContext || !this.isSirenPlaying) return;
                const t = this.audioContext.currentTime;
                if (toggle) {
                    osc.frequency.linearRampToValueAtTime(600, t + 0.35);
                } else {
                    osc.frequency.linearRampToValueAtTime(1100, t + 0.35);
                }
                toggle = !toggle;
            }, 400);

            osc.connect(gain);
            gain.connect(this.audioContext.destination);
            osc.start();

            // Store references for clean stop and leak prevention
            this.sirenOscillator = osc;
            this.sirenGainNode = gain;
            this.isSirenPlaying = true;
        } catch (e) {
            console.warn("Could not start siren audio:", e);
            this.isSirenPlaying = false;
        }
    }

    stopSiren() {
        if (!this.isSirenPlaying && !this.audioContext) return;
        try {
            if (this.sirenInterval) {
                clearInterval(this.sirenInterval);
                this.sirenInterval = null;
            }
            if (this.sirenOscillator) {
                try {
                    this.sirenOscillator.stop();
                    this.sirenOscillator.disconnect();
                } catch {}
            }
            if (this.sirenGainNode) {
                try { this.sirenGainNode.disconnect(); } catch {}
            }
            if (this.audioContext) {
                this.audioContext.close().catch(() => {});
            }
        } catch (e) {
            console.warn("Error stopping siren:", e);
        } finally {
            this.isSirenPlaying = false;
            this.sirenOscillator = null;
            this.sirenGainNode = null;
            this.audioContext = null;
        }
    }

    // Single reused AudioContext for countdown beeps to prevent browser context exhaustion
    playBeep(freq = 880, duration = 0.15) {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;

            if (!this.sharedBeepContext || this.sharedBeepContext.state === 'closed') {
                this.sharedBeepContext = new AudioCtx();
            }
            if (this.sharedBeepContext.state === 'suspended') {
                this.sharedBeepContext.resume().catch(() => {});
            }

            const ctx = this.sharedBeepContext;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.frequency.setValueAtTime(freq, ctx.currentTime);
            gain.gain.setValueAtTime(0.2, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + duration);

            osc.onended = () => {
                try {
                    osc.disconnect();
                    gain.disconnect();
                } catch {}
            };
        } catch {
            // Ignored if sound blocked by browser policy
        }
    }

    /**
     * Queries device battery level if Battery Status API is available
     */
    async getBatteryStatus() {
        if (typeof navigator !== 'undefined' && typeof navigator.getBattery === 'function') {
            try {
                const battery = await navigator.getBattery();
                const levelPercent = Math.round(battery.level * 100);
                const charging = battery.charging ? "Charging" : "Discharging";
                return `${levelPercent}% (${charging})`;
            } catch {
                return null;
            }
        }
        return null;
    }

    // =========================================================================
    // SOS EXECUTION & EMERGENCY BROADCAST ENGINE (RICHER TELEMETRY)
    // =========================================================================

    /**
     * Executes the SOS preparation workflow for a specific emergency type
     * Generates rich distress message with battery status, last 3 GPS points, nearest facility
     */
    async executeSOS(sosType) {
        const category = EMERGENCY_CATEGORIES[sosType.toUpperCase()] || EMERGENCY_CATEGORIES.POLICE;
        const position = this.currentPosition || APP_CONFIG.defaultLocation;
        const nearestFacility = this.getNearestFacility(sosType);

        // Fetch home contacts & user profile
        const contacts = await supabaseService.getContacts();
        const profile = await supabaseService.getProfile();

        // Determine destination call phone number (nearest facility or national hotline)
        const primaryPhone = nearestFacility?.phone || category.defaultHotline;

        // Query Battery Level
        const batteryStatus = await this.getBatteryStatus();

        // Generate Google Maps URL
        const mapsLink = `https://maps.google.com/?q=${position.lat},${position.lng}`;

        // Construct Rich Emergency Broadcast Message
        let emergencyMessage = `🚨 *RESQ360 EMERGENCY ALERT* 🚨\n`;
        emergencyMessage += `TYPE: ${category.name.toUpperCase()} SOS\n`;
        emergencyMessage += `NAME: ${profile?.full_name || 'Anonymous User'}\n`;
        emergencyMessage += `MY CURRENT LOCATION: ${mapsLink}\n`;
        emergencyMessage += `ADDRESS: ${position.address || 'GPS Coordinates Provided'}\n`;

        if (position.isMoving || (position.speedKmH && position.speedKmH > 1.5)) {
            emergencyMessage += `MOTION: 🏃 Moving at ${position.speedKmH} km/h (Heading ${position.headingCardinal || 'N'} / ${position.heading || 0}°)\n`;
        }

        if (batteryStatus) {
            emergencyMessage += `BATTERY: 🔋 ${batteryStatus}\n`;
        }

        // Include nearest facility in alert text
        if (nearestFacility) {
            emergencyMessage += `NEAREST FACILITY: ${nearestFacility.name} (${nearestFacility.distanceFormatted || nearestFacility.distanceKm + ' km'} away) - Phone: ${primaryPhone}\n`;
        }

        // Include last 3 known position frames if user was moving
        if (this.movementHistory && this.movementHistory.length >= 2) {
            const recentFrames = this.movementHistory.slice(-3).reverse();
            emergencyMessage += `RECENT GPS TRAIL:\n`;
            recentFrames.forEach((frame, idx) => {
                const timeStr = new Date(frame.timestamp).toLocaleTimeString();
                emergencyMessage += ` ${idx + 1}) ${frame.lat.toFixed(5)}, ${frame.lng.toFixed(5)} at ${timeStr} (${frame.speedKmH || 0} km/h)\n`;
            });
        }

        emergencyMessage += `TIME: ${new Date().toLocaleString()}\n`;

        if (sosType === 'medical' && profile) {
            if (profile.blood_group) emergencyMessage += `BLOOD GROUP: ${profile.blood_group}\n`;
            if (profile.allergies && profile.allergies !== 'None') emergencyMessage += `ALLERGIES: ${profile.allergies}\n`;
            if (profile.medical_notes && profile.medical_notes !== 'None') emergencyMessage += `MEDICAL NOTES: ${profile.medical_notes}\n`;
        }

        emergencyMessage += `\nPlease send immediate help or contact emergency responders!`;

        // Pre-generate WhatsApp and SMS sharing links for home contacts
        const contactLinks = contacts.map(c => {
            const cleanPhone = (c.phone_number || '').replace(/[^0-9+]/g, '');
            return {
                id: c.id,
                name: c.name,
                phone: c.phone_number,
                relationship: c.relationship,
                isPrimary: !!c.is_primary,
                isDemo: !!c.is_demo,
                callUrl: `tel:${cleanPhone}`,
                whatsappUrl: `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodeURIComponent(emergencyMessage)}`,
                smsUrl: `sms:${cleanPhone}?&body=${encodeURIComponent(emergencyMessage)}`
            };
        });

        // Direct call URL to nearest facility
        const cleanFacilityPhone = primaryPhone.replace(/[^0-9+*#]/g, '');
        const directCallUrl = `tel:${cleanFacilityPhone}`;

        // Direct universal emergency call URL
        const universalCallUrl = `tel:${APP_CONFIG.emergencyHotlines.universal}`;

        // Return prepared payload (Supabase logging is managed with status "pending" -> "triggered" in uiModals)
        const logData = {
            sosType,
            latitude: position.lat,
            longitude: position.lng,
            accuracy: position.accuracy,
            address: position.address,
            facilityName: nearestFacility?.name || "Local Emergency Unit",
            distanceKm: nearestFacility?.distanceKm || 0,
            facilityPhone: primaryPhone,
            contactsCount: contacts.length
        };

        return {
            sosType,
            category,
            position,
            nearestFacility,
            primaryPhone,
            directCallUrl,
            universalCallUrl,
            emergencyMessage,
            contactLinks,
            mapsLink,
            logData
        };
    }
}

// Export singleton instance
export const emergencyEngine = new EmergencyEngine();
