// ============================================================================
// ResQ360 - Tactical Security Service & Master PIN Vault (js/securityService.js)
// PBKDF2 Cryptographic Hashing, Per-Install Random Salt, Exponential Lockout
// Device-Level Convenience Lock for App Screen, SOS Disarm Duress & Medical ID
// ============================================================================

class SecurityService {
    constructor() {
        this.isLocked = false;
        this.failedAttempts = 0;
        this.lockoutUntil = null;
        this.settings = {
            appLockEnabled: false,          // Lock app on launch
            disarmPinEnabled: false,        // Require PIN to cancel active SOS (anti-duress)
            vaultProtectionEnabled: false,  // Require PIN for Medical ID & editing contacts
            autoLockMinutes: 0              // 0 = disabled, or 5, 15, 30 mins
        };
        this.lastActivityTime = Date.now();
        this.activeAuthPromise = null;
        this.saltHex = null;
    }

    init() {
        this.ensureSalt();
        this.loadSettings();
        this.loadLockoutState();

        // Check if app lock on launch is enabled and a PIN actually exists
        if (this.settings.appLockEnabled && this.hasPIN()) {
            this.isLocked = true;
        } else if (!this.hasPIN()) {
            // Disallow lock if no PIN exists
            this.settings.appLockEnabled = false;
            this.settings.disarmPinEnabled = false;
            this.settings.vaultProtectionEnabled = false;
            this.saveSettings(this.settings);
        }

        // Setup auto-lock activity listener
        if (typeof window !== 'undefined') {
            ['mousedown', 'keydown', 'touchstart', 'scroll'].forEach(evt => {
                window.addEventListener(evt, () => {
                    this.lastActivityTime = Date.now();
                }, { passive: true });
            });

            // Check auto-lock periodically
            setInterval(() => this.checkAutoLock(), 30000);
        }
    }

    // Ensures a cryptographic 128-bit random salt exists per browser install
    ensureSalt() {
        try {
            let existingSalt = localStorage.getItem('resq360_security_salt');
            if (!existingSalt) {
                const randomBytes = new Uint8Array(16);
                if (window.crypto && window.crypto.getRandomValues) {
                    window.crypto.getRandomValues(randomBytes);
                } else {
                    for (let i = 0; i < 16; i++) {
                        randomBytes[i] = Math.floor(Math.random() * 256);
                    }
                }
                existingSalt = Array.from(randomBytes).map(b => b.toString(16).padStart(2, '0')).join('');
                localStorage.setItem('resq360_security_salt', existingSalt);
            }
            this.saltHex = existingSalt;
        } catch (e) {
            console.warn('Could not initialize salt:', e);
            this.saltHex = 'resq360_fallback_salt_' + Date.now();
        }
    }

    hasPIN() {
        try {
            return !!localStorage.getItem('resq360_security_pin');
        } catch {
            return false;
        }
    }

    // Load persisted lockout state across reloads/sessions
    loadLockoutState() {
        try {
            const savedAttempts = parseInt(localStorage.getItem('resq360_security_failed_attempts') || '0', 10);
            const savedLockoutUntil = parseInt(localStorage.getItem('resq360_security_lockout_until') || '0', 10);
            
            this.failedAttempts = isNaN(savedAttempts) ? 0 : savedAttempts;
            if (!isNaN(savedLockoutUntil) && savedLockoutUntil > Date.now()) {
                this.lockoutUntil = savedLockoutUntil;
            } else {
                this.lockoutUntil = null;
                localStorage.removeItem('resq360_security_lockout_until');
            }
        } catch (e) {
            console.warn('Could not load lockout state:', e);
        }
    }

    persistLockoutState() {
        try {
            localStorage.setItem('resq360_security_failed_attempts', String(this.failedAttempts));
            if (this.lockoutUntil) {
                localStorage.setItem('resq360_security_lockout_until', String(this.lockoutUntil));
            } else {
                localStorage.removeItem('resq360_security_lockout_until');
            }
        } catch (e) {
            console.warn('Could not persist lockout state:', e);
        }
    }

    // Load settings from localStorage WITHOUT silently creating a default PIN
    loadSettings() {
        try {
            const savedSettings = localStorage.getItem('resq360_security_settings');
            if (savedSettings) {
                this.settings = { ...this.settings, ...JSON.parse(savedSettings) };
            }
        } catch (e) {
            console.warn('Could not load security settings:', e);
        }
    }

    saveSettings(newSettings) {
        this.settings = { ...this.settings, ...newSettings };
        try {
            localStorage.setItem('resq360_security_settings', JSON.stringify(this.settings));
        } catch (e) {
            console.warn('Could not save security settings:', e);
        }
    }

    /**
     * PBKDF2 Password-Based Key Derivation Function (100,000 iterations, SHA-256)
     * Combines PIN with per-install random salt
     */
    async hashPIN(pin) {
        if (!pin) return '';

        if (!this.saltHex) this.ensureSalt();
        const saltBytes = new Uint8Array(
            (this.saltHex.match(/.{1,2}/g) || []).map(byte => parseInt(byte, 16))
        );

        if (window.crypto && window.crypto.subtle && window.crypto.subtle.importKey) {
            try {
                const encoder = new TextEncoder();
                const pinKeyMaterial = await window.crypto.subtle.importKey(
                    'raw',
                    encoder.encode(pin),
                    { name: 'PBKDF2' },
                    false,
                    ['deriveBits']
                );

                const derivedBits = await window.crypto.subtle.deriveBits(
                    {
                        name: 'PBKDF2',
                        salt: saltBytes,
                        iterations: 100000,
                        hash: 'SHA-256'
                    },
                    pinKeyMaterial,
                    256
                );

                const hashArray = Array.from(new Uint8Array(derivedBits));
                return 'pbkdf2$' + hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
            } catch (err) {
                console.warn('WebCrypto PBKDF2 failed, using SHA-256 digest:', err);
            }
        }

        // Fallback SHA-256 with per-install salt
        try {
            const msgBuffer = new TextEncoder().encode(pin + ':' + this.saltHex);
            const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgBuffer);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            return 'sha256$' + hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
        } catch {
            let h = 0;
            const str = pin + ':' + this.saltHex;
            for (let i = 0; i < str.length; i++) {
                h = ((h << 5) - h) + str.charCodeAt(i);
                h |= 0;
            }
            return 'h_' + h;
        }
    }

    async setPIN(newPin) {
        if (!newPin || newPin.length < 4 || newPin.length > 8) {
            throw new Error('PIN must be between 4 and 8 digits');
        }
        if (!/^\d+$/.test(newPin)) {
            throw new Error('PIN must contain only numbers');
        }
        const hashed = await this.hashPIN(newPin);
        localStorage.setItem('resq360_security_pin', hashed);
        
        // Reset lockout on new PIN setup
        this.failedAttempts = 0;
        this.lockoutUntil = null;
        this.persistLockoutState();
        return true;
    }

    /**
     * Calculates exponential backoff lockout time in seconds
     * 5 attempts: 30s
     * 6 attempts: 60s
     * 7 attempts: 120s
     * 8+ attempts: 300s (5 minutes)
     */
    calculateLockoutSeconds(attempts) {
        if (attempts <= 4) return 0;
        if (attempts === 5) return 30;
        if (attempts === 6) return 60;
        if (attempts === 7) return 120;
        return 300;
    }

    async verifyPIN(enteredPin) {
        this.loadLockoutState();

        // Check if currently locked out
        if (this.lockoutUntil && Date.now() < this.lockoutUntil) {
            const remainingSecs = Math.ceil((this.lockoutUntil - Date.now()) / 1000);
            return {
                success: false,
                isLockedOut: true,
                remainingSecs,
                message: `Too many failed attempts. Device locked for ${remainingSecs}s.`
            };
        }

        const storedHash = localStorage.getItem('resq360_security_pin');
        if (!storedHash) {
            return {
                success: false,
                noPINSet: true,
                message: 'No Security PIN is configured. Please create a PIN first.'
            };
        }

        const enteredHash = await this.hashPIN(enteredPin);

        if (storedHash === enteredHash) {
            this.failedAttempts = 0;
            this.lockoutUntil = null;
            this.persistLockoutState();
            this.lastActivityTime = Date.now();
            return { success: true };
        } else {
            this.failedAttempts++;
            const lockoutSecs = this.calculateLockoutSeconds(this.failedAttempts);

            if (lockoutSecs > 0) {
                this.lockoutUntil = Date.now() + (lockoutSecs * 1000);
                this.persistLockoutState();
                return {
                    success: false,
                    isLockedOut: true,
                    remainingSecs: lockoutSecs,
                    message: `Security Lockout: ${this.failedAttempts} incorrect attempts. Locked for ${lockoutSecs}s.`
                };
            }

            this.persistLockoutState();
            const attemptsLeft = 5 - this.failedAttempts;
            return {
                success: false,
                isLockedOut: false,
                attemptsLeft,
                message: `Incorrect Security PIN (${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} remaining).`
            };
        }
    }

    checkAutoLock() {
        if (!this.settings.appLockEnabled || this.settings.autoLockMinutes <= 0 || this.isLocked) {
            return;
        }

        const elapsedMs = Date.now() - this.lastActivityTime;
        const limitMs = this.settings.autoLockMinutes * 60 * 1000;

        if (elapsedMs >= limitMs) {
            this.lockApp();
        }
    }

    lockApp() {
        if (!this.hasPIN()) return;
        this.isLocked = true;
        const lockModal = document.getElementById('appLockModal');
        if (lockModal) {
            lockModal.classList.remove('hidden');
        }
    }

    unlockApp() {
        this.isLocked = false;
        this.lastActivityTime = Date.now();
        const lockModal = document.getElementById('appLockModal');
        if (lockModal) {
            lockModal.classList.add('hidden');
        }
    }

    removePIN() {
        try {
            localStorage.removeItem('resq360_security_pin');
            localStorage.removeItem('resq360_pin_hash_pbkdf2');
            localStorage.removeItem('resq360_security_failed_attempts');
            localStorage.removeItem('resq360_security_lockout_until');
            localStorage.removeItem('resq360_lockout_state');
            this.failedAttempts = 0;
            this.lockoutUntil = null;
            this.isLocked = false;
            this.settings.appLockEnabled = false;
            this.settings.disarmPinEnabled = false;
            this.settings.vaultProtectionEnabled = false;
            this.saveSettings(this.settings);
            this.unlockApp();
            return true;
        } catch (e) {
            console.warn('Error removing PIN:', e);
            return false;
        }
    }
}

export const securityService = new SecurityService();
