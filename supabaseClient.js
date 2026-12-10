// ============================================================================
// ResQ360 - Supabase Client & Backend Service
// ============================================================================

import { APP_CONFIG } from './config.js';

// CDN URL for Supabase JS Client
const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

/**
 * Sanitizes and normalizes Supabase Project URL to prevent "Invalid path specified in request URL" errors
 * @param {string} rawUrl 
 * @returns {string} Clean Base URL format: https://[project-ref].supabase.co
 */
export function sanitizeSupabaseUrl(rawUrl) {
    if (!rawUrl) return "";
    let url = rawUrl.trim().replace(/^["']|["']$/g, ''); // remove surrounding quotes

    // Check if user accidentally pasted the dashboard URL: https://supabase.com/dashboard/project/<project_ref>
    const dashboardMatch = url.match(/supabase\.com\/dashboard\/project\/([a-zA-Z0-9_-]+)/i);
    if (dashboardMatch && dashboardMatch[1]) {
        return `https://${dashboardMatch[1]}.supabase.co`;
    }

    // Check if user entered just the project reference (e.g. abcdefghijklmnop)
    if (/^[a-zA-Z0-9_-]{15,35}$/.test(url)) {
        return `https://${url}.supabase.co`;
    }

    // Ensure protocol
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
        url = 'https://' + url;
    }

    try {
        const parsed = new URL(url);
        // Supabase base URL MUST ONLY be protocol + host with NO pathname
        return `${parsed.protocol}//${parsed.host}`;
    } catch (e) {
        return url.replace(/\/+$/, '');
    }
}

/**
 * Sanitizes Supabase Anon Key
 * @param {string} rawKey 
 * @returns {string}
 */
export function sanitizeSupabaseKey(rawKey) {
    if (!rawKey) return "";
    let key = rawKey.trim().replace(/^["']|["']$/g, '');
    if (key.startsWith('Bearer ')) {
        key = key.replace(/^Bearer\s+/i, '');
    }
    return key;
}

class SupabaseService {
    constructor() {
        this.client = null;
        this.isInitialized = false;
        this.currentUser = null;
        this.authStateListeners = [];
        this.loadCredentials();
        if (typeof window !== 'undefined') {
            window.addEventListener('online', () => this.syncOfflineQueue());
        }
    }

    // Load saved Supabase credentials from localStorage or defaults
    loadCredentials() {
        const rawUrl = localStorage.getItem("resq360_supabase_url") || "";
        const rawKey = localStorage.getItem("resq360_supabase_key") || "";

        this.supabaseUrl = sanitizeSupabaseUrl(rawUrl);
        this.supabaseAnonKey = sanitizeSupabaseKey(rawKey);
        
        // Check for saved local demo session
        const savedDemoUser = localStorage.getItem("resq360_demo_user");
        if (savedDemoUser && !this.isConnected()) {
            try {
                this.currentUser = JSON.parse(savedDemoUser);
            } catch (e) {
                this.currentUser = null;
            }
        }
    }

    // Save Supabase credentials with auto-sanitization
    async saveCredentials(rawUrl, rawKey) {
        const cleanUrl = sanitizeSupabaseUrl(rawUrl);
        const cleanKey = sanitizeSupabaseKey(rawKey);

        this.supabaseUrl = cleanUrl;
        this.supabaseAnonKey = cleanKey;

        localStorage.setItem("resq360_supabase_url", cleanUrl);
        localStorage.setItem("resq360_supabase_key", cleanKey);

        return await this.initClient();
    }

    // Initialize Supabase Client
    async init() {
        return await this.initClient();
    }

    get isConfigured() {
        return this.isConnected();
    }

    async initClient() {
        if (!this.supabaseUrl || !this.supabaseAnonKey) {
            this.client = null;
            this.isInitialized = false;
            // Retain demo user if logged in locally
            this.notifyAuthChange(this.currentUser);
            return false;
        }

        try {
            const { createClient } = await import(SUPABASE_CDN);
            this.client = createClient(this.supabaseUrl, this.supabaseAnonKey, {
                auth: {
                    persistSession: true,
                    autoRefreshToken: true,
                    detectSessionInUrl: true
                }
            });

            this.isInitialized = true;

            // Listen to Supabase Auth State Changes
            this.client.auth.onAuthStateChange(async (event, session) => {
                this.currentUser = session?.user || null;
                this.notifyAuthChange(this.currentUser, session);
            });

            // Get initial user session
            const { data: { session } } = await this.client.auth.getSession();
            this.currentUser = session?.user || null;
            this.notifyAuthChange(this.currentUser, session);
            return true;
        } catch (error) {
            console.error("Failed to initialize Supabase client:", error);
            this.isInitialized = false;
            this.client = null;
            return false;
        }
    }

    // Check if live Supabase is active
    isConnected() {
        return this.isInitialized && this.client !== null;
    }

    // Register auth change listener
    onAuthStateChange(callback) {
        if (typeof callback === 'function') {
            this.authStateListeners.push(callback);
            // Fire immediately with current state
            callback(this.currentUser);
        }
    }

    notifyAuthChange(user, session = null) {
        this.authStateListeners.forEach(cb => {
            try {
                cb(user, session);
            } catch (err) {
                console.error("Error in auth state listener:", err);
            }
        });
    }

    // =========================================================================
    // AUTHENTICATION METHODS (WITH SEAMLESS DEMO MODE FALLBACK)
    // =========================================================================

    async signUp(email, password, fullName, phoneNumber) {
        // If live Supabase is connected, use Supabase Auth
        if (this.isConnected()) {
            try {
                const { data, error } = await this.client.auth.signUp({
                    email,
                    password,
                    options: {
                        data: {
                            full_name: fullName,
                            phone_number: phoneNumber
                        }
                    }
                });

                if (error) throw error;
                this.currentUser = data.user;
                return { data, error: null, isDemo: false };
            } catch (error) {
                return { data: null, error, isDemo: false };
            }
        }

        // Demo Mode Fallback: Create local account in localStorage
        const demoUser = {
            id: 'demo-user-' + Date.now(),
            email: email,
            user_metadata: {
                full_name: fullName || email.split('@')[0],
                phone_number: phoneNumber || "+1 (555) 019-2834"
            }
        };

        this.currentUser = demoUser;
        localStorage.setItem("resq360_demo_user", JSON.stringify(demoUser));

        // Save demo profile
        const profile = {
            full_name: fullName || email.split('@')[0],
            phone_number: phoneNumber || "+1 (555) 019-2834",
            blood_group: "O+",
            allergies: "None",
            medical_notes: "None"
        };
        localStorage.setItem("resq360_user_profile", JSON.stringify(profile));

        this.notifyAuthChange(demoUser);
        return { data: { user: demoUser }, error: null, isDemo: true };
    }

    async signIn(email, password) {
        // If live Supabase is connected, use Supabase Auth
        if (this.isConnected()) {
            try {
                const { data, error } = await this.client.auth.signInWithPassword({
                    email,
                    password
                });

                if (error) throw error;
                this.currentUser = data.user;
                return { data, error: null, isDemo: false };
            } catch (error) {
                return { data: null, error, isDemo: false };
            }
        }

        // Demo Mode Fallback: Sign in locally
        const existingProfile = JSON.parse(localStorage.getItem("resq360_user_profile") || "{}");
        const demoUser = {
            id: 'demo-user-session',
            email: email,
            user_metadata: {
                full_name: existingProfile.full_name || email.split('@')[0],
                phone_number: existingProfile.phone_number || "+1 (555) 019-2834"
            }
        };

        this.currentUser = demoUser;
        localStorage.setItem("resq360_demo_user", JSON.stringify(demoUser));
        this.notifyAuthChange(demoUser);
        return { data: { user: demoUser }, error: null, isDemo: true };
    }

    async signOut() {
        if (this.isConnected()) {
            await this.client.auth.signOut();
        }
        localStorage.removeItem("resq360_demo_user");
        this.currentUser = null;
        this.notifyAuthChange(null);
        return { error: null };
    }

    async resetPassword(email) {
        if (this.isConnected()) {
            try {
                const { data, error } = await this.client.auth.resetPasswordForEmail(email);
                if (error) throw error;
                return { data, error: null };
            } catch (error) {
                return { data: null, error };
            }
        }
        return { data: { message: "Password reset link sent (Demo Mode)" }, error: null };
    }

    getCurrentUser() {
        return this.currentUser;
    }

    // =========================================================================
    // USER PROFILE METHODS
    // =========================================================================

    async getProfile(userId = null) {
        const uid = userId || this.currentUser?.id;
        
        // If not connected or demo user, fallback to local storage
        if (!this.isConnected() || !uid || uid.startsWith('demo-')) {
            const local = localStorage.getItem("resq360_user_profile");
            return local ? JSON.parse(local) : {
                full_name: this.currentUser?.user_metadata?.full_name || "Demo Citizen",
                phone_number: this.currentUser?.user_metadata?.phone_number || "+1 (555) 000-0000",
                blood_group: "O+",
                allergies: "None",
                medical_notes: "None",
                emergency_address: "Not set"
            };
        }

        try {
            const { data, error } = await this.client
                .from('profiles')
                .select('*')
                .eq('id', uid)
                .single();

            if (error && error.code !== 'PGRST116') {
                console.warn("Could not fetch profile from Supabase:", error);
            }
            return data || null;
        } catch (err) {
            console.error("Profile fetch error:", err);
            return null;
        }
    }

    async updateProfile(profileData) {
        const uid = this.currentUser?.id;

        // Local storage backup
        localStorage.setItem("resq360_user_profile", JSON.stringify(profileData));

        if (!this.isConnected() || !uid || uid.startsWith('demo-')) {
            if (this.currentUser) {
                this.currentUser.user_metadata = {
                    ...(this.currentUser.user_metadata || {}),
                    full_name: profileData.full_name,
                    phone_number: profileData.phone_number
                };
                localStorage.setItem("resq360_demo_user", JSON.stringify(this.currentUser));
                this.notifyAuthChange(this.currentUser);
            }
            return { data: profileData, error: null };
        }

        try {
            const { data, error } = await this.client
                .from('profiles')
                .upsert({
                    id: uid,
                    ...profileData,
                    updated_at: new Date().toISOString()
                })
                .select()
                .single();

            if (error) throw error;
            return { data, error: null };
        } catch (error) {
            console.error("Failed to update profile in Supabase:", error);
            return { data: profileData, error };
        }
    }

    // =========================================================================
    // EMERGENCY CONTACTS CRUD
    // =========================================================================

    async getContacts() {
        const uid = this.currentUser?.id;

        // If not connected or guest/demo, load from localStorage with fallback defaults
        if (!this.isConnected() || !uid || uid.startsWith('demo-')) {
            const saved = localStorage.getItem("resq360_emergency_contacts");
            if (saved) {
                try {
                    return JSON.parse(saved);
                } catch {
                    return APP_CONFIG.defaultDemoContacts;
                }
            }
            return APP_CONFIG.defaultDemoContacts;
        }

        try {
            const { data, error } = await this.client
                .from('emergency_contacts')
                .select('*')
                .eq('user_id', uid)
                .order('is_primary', { ascending: false })
                .order('created_at', { ascending: true });

            if (error) throw error;
            
            // If user has no contacts in DB yet, fallback to default demo contacts
            if (!data || data.length === 0) {
                return APP_CONFIG.defaultDemoContacts;
            }
            return data;
        } catch (error) {
            console.warn("Error loading contacts from Supabase, using local fallback:", error);
            const saved = localStorage.getItem("resq360_emergency_contacts");
            return saved ? JSON.parse(saved) : APP_CONFIG.defaultDemoContacts;
        }
    }

    async addContact(contact) {
        const uid = this.currentUser?.id;

        // Fallback for offline / demo mode
        if (!this.isConnected() || !uid || uid.startsWith('demo-')) {
            const current = await this.getContacts();
            const newContact = {
                id: 'local-' + Date.now(),
                ...contact,
                created_at: new Date().toISOString()
            };
            const updated = [newContact, ...current];
            localStorage.setItem("resq360_emergency_contacts", JSON.stringify(updated));
            return { data: newContact, error: null };
        }

        try {
            const { data, error } = await this.client
                .from('emergency_contacts')
                .insert({
                    user_id: uid,
                    name: contact.name,
                    phone_number: contact.phone_number,
                    relationship: contact.relationship || 'Family',
                    is_primary: !!contact.is_primary
                })
                .select()
                .single();

            if (error) throw error;
            return { data, error: null };
        } catch (error) {
            console.error("Failed to add contact to Supabase:", error);
            return { data: null, error };
        }
    }

    async updateContact(contactId, updates) {
        const uid = this.currentUser?.id;

        if (!this.isConnected() || !uid || contactId.startsWith('demo-') || contactId.startsWith('local-') || uid.startsWith('demo-')) {
            const current = await this.getContacts();
            const updated = current.map(c => c.id === contactId ? { ...c, ...updates } : c);
            localStorage.setItem("resq360_emergency_contacts", JSON.stringify(updated));
            return { data: updates, error: null };
        }

        try {
            const { data, error } = await this.client
                .from('emergency_contacts')
                .update({
                    ...updates,
                    updated_at: new Date().toISOString()
                })
                .eq('id', contactId)
                .eq('user_id', uid)
                .select()
                .single();

            if (error) throw error;
            return { data, error: null };
        } catch (error) {
            return { data: null, error };
        }
    }

    async deleteContact(contactId) {
        const uid = this.currentUser?.id;

        if (!this.isConnected() || !uid || contactId.startsWith('demo-') || contactId.startsWith('local-') || uid.startsWith('demo-')) {
            const current = await this.getContacts();
            const updated = current.filter(c => c.id !== contactId);
            localStorage.setItem("resq360_emergency_contacts", JSON.stringify(updated));
            return { success: true, error: null };
        }

        try {
            const { error } = await this.client
                .from('emergency_contacts')
                .delete()
                .eq('id', contactId)
                .eq('user_id', uid);

            if (error) throw error;
            return { success: true, error: null };
        } catch (error) {
            return { success: false, error };
        }
    }

    // =========================================================================
    // SOS INCIDENT LOGGING & OFFLINE QUEUE (PART 2-H)
    // =========================================================================

    getOfflineQueue() {
        try {
            return JSON.parse(localStorage.getItem("resq360_offline_sos_queue") || "[]");
        } catch {
            return [];
        }
    }

    saveOfflineQueue(queue) {
        try {
            localStorage.setItem("resq360_offline_sos_queue", JSON.stringify(queue));
            window.dispatchEvent(new CustomEvent('resq360:queue_changed', { detail: { count: queue.length } }));
        } catch (e) {
            console.warn("Failed saving offline SOS queue:", e);
        }
    }

    getQueuedCount() {
        return this.getOfflineQueue().length;
    }

    async logSOSEvent(eventData, initialStatus = 'pending') {
        const uid = this.currentUser?.id || null;
        const localId = 'sos-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5);

        const logEntry = {
            id: localId,
            user_id: uid,
            sos_type: eventData.sosType,
            latitude: eventData.latitude,
            longitude: eventData.longitude,
            accuracy: eventData.accuracy || null,
            address: eventData.address || "Unknown Location",
            nearest_facility_name: eventData.facilityName || null,
            nearest_facility_distance_km: eventData.distanceKm || null,
            nearest_facility_phone: eventData.facilityPhone || null,
            contacts_notified_count: eventData.contactsCount || 0,
            status: initialStatus, // 'pending', 'triggered', 'canceled'
            created_at: new Date().toISOString(),
            is_synced: false
        };

        // Always save to local storage history
        try {
            const existingHistory = JSON.parse(localStorage.getItem("resq360_sos_history") || "[]");
            existingHistory.unshift(logEntry);
            localStorage.setItem("resq360_sos_history", JSON.stringify(existingHistory.slice(0, 50)));
        } catch (err) {
            console.warn("Failed saving SOS log locally:", err);
        }

        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

        // If Supabase is connected and online, insert record
        if (isOnline && this.isConnected() && uid && !uid.startsWith('demo-')) {
            try {
                const { data, error } = await this.client
                    .from('sos_logs')
                    .insert({
                        user_id: uid,
                        sos_type: eventData.sosType,
                        latitude: eventData.latitude,
                        longitude: eventData.longitude,
                        accuracy: eventData.accuracy || null,
                        address: eventData.address || null,
                        nearest_facility_name: eventData.facilityName || null,
                        nearest_facility_distance_km: eventData.distanceKm || null,
                        nearest_facility_phone: eventData.facilityPhone || null,
                        contacts_notified_count: eventData.contactsCount || 0,
                        status: initialStatus
                    })
                    .select()
                    .single();

                if (!error && data) {
                    logEntry.supabase_id = data.id;
                    logEntry.is_synced = true;
                    this.updateLocalHistoryEntry(logEntry);
                    return data;
                } else if (error) {
                    console.warn("Supabase SOS log insert warning:", error);
                }
            } catch (err) {
                console.error("Failed to log SOS event to Supabase:", err);
            }
        }

        // If offline or insert failed, add to offline sync queue
        const queue = this.getOfflineQueue();
        queue.push(logEntry);
        this.saveOfflineQueue(queue);

        return logEntry;
    }

    async updateSOSStatus(logId, newStatus) {
        if (!logId) return;

        // 1. Update in local history
        try {
            const existingHistory = JSON.parse(localStorage.getItem("resq360_sos_history") || "[]");
            const entry = existingHistory.find(item => item.id === logId || item.supabase_id === logId);
            if (entry) {
                entry.status = newStatus;
                entry.updated_at = new Date().toISOString();
                localStorage.setItem("resq360_sos_history", JSON.stringify(existingHistory));
            }
        } catch (e) {
            console.warn("Error updating local SOS history status:", e);
        }

        // 2. Update in offline queue if present
        const queue = this.getOfflineQueue();
        const queuedItem = queue.find(item => item.id === logId || item.supabase_id === logId);
        if (queuedItem) {
            queuedItem.status = newStatus;
            this.saveOfflineQueue(queue);
        }

        // 3. Update in Supabase if online and synced
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (isOnline && this.isConnected()) {
            try {
                // If it's a UUID, update by id directly
                const targetId = queuedItem?.supabase_id || logId;
                if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId)) {
                    await this.client
                        .from('sos_logs')
                        .update({ status: newStatus })
                        .eq('id', targetId);
                }
            } catch (err) {
                console.warn("Failed updating SOS status in Supabase:", err);
            }
        }
    }

    updateLocalHistoryEntry(updatedEntry) {
        try {
            const existingHistory = JSON.parse(localStorage.getItem("resq360_sos_history") || "[]");
            const idx = existingHistory.findIndex(i => i.id === updatedEntry.id);
            if (idx !== -1) {
                existingHistory[idx] = { ...existingHistory[idx], ...updatedEntry };
                localStorage.setItem("resq360_sos_history", JSON.stringify(existingHistory));
            }
        } catch {}
    }

    async syncOfflineQueue() {
        const queue = this.getOfflineQueue();
        if (queue.length === 0) return;

        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        if (!isOnline || !this.isConnected()) return;

        const uid = this.currentUser?.id;
        if (!uid || uid.startsWith('demo-')) return;

        console.log(`[ResQ360 Queue] Attempting to sync ${queue.length} offline SOS log(s)...`);

        const remainingQueue = [];
        for (const item of queue) {
            try {
                const { data, error } = await this.client
                    .from('sos_logs')
                    .insert({
                        user_id: uid,
                        sos_type: item.sos_type,
                        latitude: item.latitude,
                        longitude: item.longitude,
                        accuracy: item.accuracy,
                        address: item.address,
                        nearest_facility_name: item.nearest_facility_name,
                        nearest_facility_distance_km: item.nearest_facility_distance_km,
                        nearest_facility_phone: item.nearest_facility_phone,
                        contacts_notified_count: item.contacts_notified_count,
                        status: item.status || 'triggered',
                        created_at: item.created_at
                    })
                    .select()
                    .single();

                if (!error && data) {
                    item.supabase_id = data.id;
                    item.is_synced = true;
                    this.updateLocalHistoryEntry(item);
                } else {
                    remainingQueue.push(item);
                }
            } catch (err) {
                remainingQueue.push(item);
            }
        }

        this.saveOfflineQueue(remainingQueue);
        if (remainingQueue.length === 0) {
            console.log("[ResQ360 Queue] All offline SOS logs successfully synchronized to Supabase.");
        }
    }

    async getSOSHistory() {
        const uid = this.currentUser?.id;
        if (this.isConnected() && uid && !uid.startsWith('demo-')) {
            try {
                const { data, error } = await this.client
                    .from('sos_logs')
                    .select('*')
                    .eq('user_id', uid)
                    .order('created_at', { ascending: false })
                    .limit(20);

                if (!error && data) return data;
            } catch (err) {
                console.warn("Failed fetching SOS history from Supabase:", err);
            }
        }

        // Fallback to local storage
        try {
            return JSON.parse(localStorage.getItem("resq360_sos_history") || "[]");
        } catch {
            return [];
        }
    }
}

// Export singleton instance
export const supabaseService = new SupabaseService();
