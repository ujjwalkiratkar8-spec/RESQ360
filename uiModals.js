// ============================================================================
// ResQ360 - UI Modals & Dialog Controllers (js/uiModals.js)
// Auth, Profile/Medical ID, Contacts, Settings, Mobile Hub & SOS Controller
// ============================================================================

import { APP_CONFIG, EMERGENCY_CATEGORIES } from '../config.js';
import { supabaseService } from '../supabaseClient.js';
import { emergencyEngine } from '../emergencyEngine.js';
import { mapService } from '../mapService.js';
import { securityService } from './securityService.js';
import { UIRenderer, escapeHtml } from './uiRenderer.js';

export class UIModals {
    static isSOSTriggering = false;
    static activePendingLogId = null;

    /**
     * Check if an emergency SOS is currently active
     */
    static isSOSActive() {
        const modal = document.getElementById('sosActiveModal');
        return modal && !modal.classList.contains('hidden');
    }

    /**
     * Initialize all modal dialogs and interactive toolbars
     */
    static initAll({ onContactsChanged, onProfileChanged, onFilterChanged, onSupabaseStatusChanged }) {
        this.initSecurityVaultModals();
        this.initSOSController();
        this.initAuthModal(onSupabaseStatusChanged);
        this.initProfileModal(onProfileChanged);
        this.initContactsModal(onContactsChanged);
        this.initSettingsModal(onSupabaseStatusChanged);
        this.initMobileModal();
        this.initLocationSearchModal();
        this.initMapControls(onFilterChanged);
    }

    // =========================================================================
    // 1. ACTIVE SOS EXECUTION & COUNTDOWN CONTROLLER (RE-ENTRANCY SAFE)
    // =========================================================================

    static initSOSController() {
        let countdownTimer = null;

        const handleSOSTrigger = async (sosType) => {
            // (a) Re-entrancy guard to prevent double-taps firing two flows
            if (UIModals.isSOSTriggering) {
                console.warn("[ResQ360] SOS trigger blocked: flow already in progress.");
                return;
            }
            UIModals.isSOSTriggering = true;

            const category = EMERGENCY_CATEGORIES[sosType.toUpperCase()];
            if (!category) {
                UIModals.isSOSTriggering = false;
                return;
            }

            // 1. Prepare distress telemetry payload
            const sosResult = await emergencyEngine.executeSOS(sosType);

            // (b) Log immediately with status 'pending' before abort countdown starts
            UIModals.activePendingLogId = null;
            try {
                const pendingRecord = await supabaseService.logSOSEvent(sosResult.logData, 'pending');
                UIModals.activePendingLogId = pendingRecord?.id || pendingRecord?.supabase_id || null;
            } catch (err) {
                console.warn("Could not log pending SOS:", err);
            }

            // Draw tactical route line on Leaflet map to closest facility
            if (sosResult.nearestFacility && sosResult.position) {
                mapService.highlightRouteTo(sosResult.position, sosResult.nearestFacility);
            }

            // Show Active SOS Modal
            const modal = document.getElementById('sosActiveModal');
            const iconEl = document.getElementById('sosModalIcon');
            const titleEl = document.getElementById('sosModalTitle');
            const badgeEl = document.getElementById('sosModalBadge');
            const countdownContainer = document.getElementById('sosCountdownContainer');
            const liveBox = document.getElementById('sosLiveTriggeredBox');
            const countdownNum = document.getElementById('sosCountdownNum');
            const directCallBtn = document.getElementById('sosDirectCallBtn');
            const directCallLabel = document.getElementById('sosDirectCallLabel');
            const facilityNameEl = document.getElementById('sosTargetFacilityName');
            const timeEl = document.getElementById('sosTimestampText');

            if (iconEl) iconEl.textContent = category.icon;
            if (titleEl) titleEl.textContent = `${category.name.toUpperCase()} SOS ACTIVATED`;
            if (badgeEl) badgeEl.textContent = `EMERGENCY DISPATCH • ${category.name.toUpperCase()}`;
            if (timeEl) timeEl.textContent = new Date().toLocaleTimeString();

            const targetFacility = sosResult.nearestFacility;
            const targetName = targetFacility?.name || `${category.name} Dispatch`;
            const targetPhone = sosResult.primaryPhone;

            if (facilityNameEl) facilityNameEl.textContent = `${targetName} (${targetPhone})`;
            if (directCallBtn) directCallBtn.href = sosResult.directCallUrl;
            if (directCallLabel) directCallLabel.textContent = `CALL ${targetName.toUpperCase()} (${targetPhone})`;

            // (b) SIREN AND STROBE DO NOT START DURING 3-SECOND ABORT WINDOW
            if (modal) modal.classList.remove('hidden');
            if (countdownContainer) countdownContainer.classList.remove('hidden');
            if (liveBox) liveBox.classList.add('hidden');

            let secondsLeft = 3;
            if (countdownNum) countdownNum.textContent = secondsLeft;
            emergencyEngine.playBeep(880, 0.1);

            if (countdownTimer) clearInterval(countdownTimer);

            countdownTimer = setInterval(async () => {
                secondsLeft--;
                if (secondsLeft > 0) {
                    if (countdownNum) countdownNum.textContent = secondsLeft;
                    emergencyEngine.playBeep(880, 0.1);
                } else {
                    clearInterval(countdownTimer);
                    countdownTimer = null;
                    
                    // Countdown complete -> START SIREN, STROBE & UPDATE STATUS TO 'triggered'
                    emergencyEngine.startSiren();
                    const strobeEl = document.getElementById('sosScreenFlash');
                    if (strobeEl) strobeEl.classList.add('sos-active-strobe');

                    if (UIModals.activePendingLogId) {
                        await supabaseService.updateSOSStatus(UIModals.activePendingLogId, 'triggered');
                    }

                    if (countdownContainer) countdownContainer.classList.add('hidden');
                    if (liveBox) liveBox.classList.remove('hidden');
                    emergencyEngine.playBeep(1200, 0.3);

                    // Auto prompt telephone call
                    window.location.href = sosResult.directCallUrl;
                }
            }, 1000);

            // (c) Bind Multi-Contact Broadcast Step (Every Contact + Browser Notice + Demo Check)
            UIModals.renderBroadcastContacts(sosResult);

            UIRenderer.refreshIcons();
        };

        const cancelActiveSOS = async (forceBypass = false) => {
            if (!forceBypass && securityService.settings.disarmPinEnabled && securityService.hasPIN()) {
                UIModals.promptSOSDisarm(() => cancelActiveSOS(true));
                return;
            }

            if (countdownTimer) {
                clearInterval(countdownTimer);
                countdownTimer = null;
            }

            // Update database log status to 'canceled'
            if (UIModals.activePendingLogId) {
                await supabaseService.updateSOSStatus(UIModals.activePendingLogId, 'canceled');
                UIModals.activePendingLogId = null;
            }

            emergencyEngine.stopSiren();
            const strobeEl = document.getElementById('sosScreenFlash');
            if (strobeEl) strobeEl.classList.remove('sos-active-strobe');
            const modal = document.getElementById('sosActiveModal');
            if (modal) modal.classList.add('hidden');
            mapService.clearRoute();
            UIModals.isSOSTriggering = false;
        };

        // Attach to SOS Buttons
        const btnPolice = document.getElementById('btnSosPolice');
        const btnFire = document.getElementById('btnSosFire');
        const btnMedical = document.getElementById('btnSosMedical');
        const btnAbort = document.getElementById('sosAbortBtn');

        if (btnPolice) btnPolice.addEventListener('click', () => handleSOSTrigger('police'));
        if (btnFire) btnFire.addEventListener('click', () => handleSOSTrigger('fire'));
        if (btnMedical) btnMedical.addEventListener('click', () => handleSOSTrigger('medical'));
        if (btnAbort) btnAbort.addEventListener('click', () => cancelActiveSOS());

        // Siren Toggle Button
        const toggleSirenBtn = document.getElementById('toggleSirenBtn');
        if (toggleSirenBtn) {
            toggleSirenBtn.addEventListener('click', () => {
                const label = document.getElementById('sirenBtnText');
                if (emergencyEngine.isSirenPlaying) {
                    emergencyEngine.stopSiren();
                    if (label) label.textContent = "Siren Alarm: Muted";
                } else {
                    emergencyEngine.startSiren();
                    if (label) label.textContent = "Siren Alarm: Playing";
                }
            });
        }

        // Expose trigger functions globally on UIModals
        this.handleSOSTrigger = handleSOSTrigger;
        this.cancelActiveSOS = cancelActiveSOS;
    }

    /**
     * Renders one-tap WhatsApp / SMS buttons for EVERY saved contact
     * Displays browser notice and blocks broadcast if only demo numbers exist
     */
    static renderBroadcastContacts(sosResult) {
        const container = document.getElementById('sosContactsBroadcastList');
        if (!container) return;

        const contacts = sosResult.contactLinks || [];
        const hasRealContact = contacts.some(c => !c.isDemo && !c.phone.includes('555'));

        if (!hasRealContact || contacts.length === 0) {
            container.innerHTML = `
                <div class="p-3.5 rounded-2xl bg-amber-950/60 border border-amber-500/50 space-y-2 text-left">
                    <div class="flex items-center gap-2 text-amber-300 font-bold text-xs">
                        <span>⚠️</span>
                        <span>Demo Contacts Detected (+1 555 numbers)</span>
                    </div>
                    <p class="text-[11px] text-amber-200/90 leading-relaxed">
                        Broadcast is disabled because only placeholder demo contacts exist. Please add a real emergency contact to broadcast WhatsApp & SMS distress alerts.
                    </p>
                    <button type="button" id="sosAddRealContactBtn" class="w-full py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow transition active:scale-95 cursor-pointer min-h-[44px]">
                        + Add Real Emergency Contact Now
                    </button>
                </div>
            `;

            const addBtn = container.querySelector('#sosAddRealContactBtn');
            if (addBtn) {
                addBtn.addEventListener('click', () => {
                    const contactModal = document.getElementById('contactModal');
                    if (contactModal) contactModal.classList.remove('hidden');
                });
            }
            return;
        }

        container.innerHTML = `
            <div class="space-y-2.5 text-left">
                <div class="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-300">
                    ℹ️ <strong>Browser Requirement:</strong> Web browsers cannot send SMS or WhatsApp messages silently in the background without user tap. Tap each contact below to open your messaging app with pre-filled live GPS coordinates.
                </div>

                <div class="space-y-2 max-h-44 overflow-y-auto pr-1">
                    ${contacts.map(c => {
                        const safeName = escapeHtml(c.name);
                        const safeRel = escapeHtml(c.relationship || 'Contact');
                        const safePhone = escapeHtml(c.phone);

                        return `
                            <div class="p-2.5 rounded-xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] flex items-center justify-between gap-2">
                                <div class="min-w-0">
                                    <div class="flex items-center gap-1.5">
                                        <span class="font-bold text-xs text-white truncate">${safeName}</span>
                                        ${c.isPrimary ? '<span class="text-[9px] px-1 py-0.2 rounded-full bg-red-500/20 text-red-400 font-mono font-bold">PRIMARY</span>' : ''}
                                    </div>
                                    <span class="text-[10px] text-[var(--text-muted)] font-mono">${safePhone} (${safeRel})</span>
                                </div>
                                <div class="flex items-center gap-1.5 flex-shrink-0">
                                    <a href="${c.whatsappUrl}" target="_blank" rel="noopener" class="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow transition active:scale-95 min-h-[44px] flex items-center gap-1">
                                        <span>💬</span> WhatsApp
                                    </a>
                                    <a href="${c.smsUrl}" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow transition active:scale-95 min-h-[44px] flex items-center gap-1">
                                        <span>✉️</span> SMS
                                    </a>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    // =========================================================================
    // 2. AUTH MODAL (SIGN IN / SIGN UP / DEMO MODE)
    // =========================================================================

    static initAuthModal(onSupabaseStatusChanged) {
        const authModal = document.getElementById('authModal');
        const authBtn = document.getElementById('authBtn');
        const closeAuthModalBtn = document.getElementById('closeAuthModalBtn');
        const tabSignIn = document.getElementById('tabSignIn');
        const tabSignUp = document.getElementById('tabSignUp');
        const signUpFields = document.getElementById('signUpFields');
        const authSubmitBtn = document.getElementById('authSubmitBtn');
        const authModalTitle = document.getElementById('authModalTitle');
        const authAlert = document.getElementById('authAlert');
        const authForm = document.getElementById('authForm');
        const guestModeBtn = document.getElementById('guestModeBtn');

        let isSignUp = false;

        const updateAuthMode = (signUp) => {
            isSignUp = signUp;
            if (isSignUp) {
                tabSignUp.className = "flex-1 py-2 text-xs font-bold rounded-xl bg-red-600 text-white transition";
                tabSignIn.className = "flex-1 py-2 text-xs font-bold rounded-xl text-[var(--text-muted)] hover:text-white transition";
                signUpFields.classList.remove('hidden');
                authSubmitBtn.textContent = "Create Account";
                authModalTitle.textContent = "Create ResQ360 Account";
            } else {
                tabSignIn.className = "flex-1 py-2 text-xs font-bold rounded-xl bg-red-600 text-white transition";
                tabSignUp.className = "flex-1 py-2 text-xs font-bold rounded-xl text-[var(--text-muted)] hover:text-white transition";
                signUpFields.classList.add('hidden');
                authSubmitBtn.textContent = "Sign In";
                authModalTitle.textContent = "Sign In to ResQ360";
            }
            if (authAlert) authAlert.classList.add('hidden');
        };

        if (tabSignIn) tabSignIn.addEventListener('click', () => updateAuthMode(false));
        if (tabSignUp) tabSignUp.addEventListener('click', () => updateAuthMode(true));

        if (authBtn) {
            authBtn.addEventListener('click', () => {
                if (supabaseService.currentUser) {
                    if (confirm("Are you sure you want to sign out?")) {
                        supabaseService.signOut().then(() => {
                            if (typeof onSupabaseStatusChanged === 'function') {
                                onSupabaseStatusChanged(supabaseService.isConfigured);
                            }
                        });
                    }
                } else {
                    updateAuthMode(false);
                    authModal.classList.remove('hidden');
                }
            });
        }

        if (closeAuthModalBtn) {
            closeAuthModalBtn.addEventListener('click', () => authModal.classList.add('hidden'));
        }

        if (guestModeBtn) {
            guestModeBtn.addEventListener('click', () => {
                supabaseService.enableDemoUser();
                authModal.classList.add('hidden');
                if (typeof onSupabaseStatusChanged === 'function') {
                    onSupabaseStatusChanged(false);
                }
            });
        }

        if (authForm) {
            authForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const email = document.getElementById('authEmail').value.trim();
                const password = document.getElementById('authPassword').value;
                const fullName = document.getElementById('authFullName')?.value.trim();
                const phone = document.getElementById('authPhone')?.value.trim();

                authSubmitBtn.disabled = true;
                authSubmitBtn.textContent = "Authenticating...";

                let res;
                if (isSignUp) {
                    res = await supabaseService.signUp(email, password, fullName, phone);
                } else {
                    res = await supabaseService.signIn(email, password);
                }

                authSubmitBtn.disabled = false;
                authSubmitBtn.textContent = isSignUp ? "Create Account" : "Sign In";

                if (res.success) {
                    authModal.classList.add('hidden');
                    if (typeof onSupabaseStatusChanged === 'function') {
                        onSupabaseStatusChanged(supabaseService.isConfigured);
                    }
                } else {
                    if (authAlert) {
                        authAlert.textContent = res.error?.message || "Authentication failed.";
                        authAlert.classList.remove('hidden');
                    }
                }
            });
        }
    }

    // =========================================================================
    // 3. PROFILE / MEDICAL ID MODAL
    // =========================================================================

    static initProfileModal(onProfileChanged) {
        const profileModal = document.getElementById('profileModal');
        const profileBtn = document.getElementById('profileBtn');
        const closeProfileModalBtn = document.getElementById('closeProfileModalBtn');
        const profileForm = document.getElementById('profileForm');
        const profileAlert = document.getElementById('profileAlert');

        if (profileBtn) {
            profileBtn.addEventListener('click', async () => {
                const openProfile = async () => {
                    const profile = await supabaseService.getProfile();
                    if (profile) {
                        const nameInput = document.getElementById('profileFullName');
                        const phoneInput = document.getElementById('profilePhone');
                        const bloodInput = document.getElementById('profileBloodGroup');
                        const allergiesInput = document.getElementById('profileAllergies');
                        const notesInput = document.getElementById('profileNotes');

                        if (nameInput && profile.full_name) nameInput.value = profile.full_name;
                        if (phoneInput && profile.phone_number) phoneInput.value = profile.phone_number;
                        if (bloodInput && profile.blood_group) bloodInput.value = profile.blood_group;
                        if (allergiesInput && profile.allergies) allergiesInput.value = profile.allergies;
                        if (notesInput && profile.medical_notes) notesInput.value = profile.medical_notes;
                    }
                    profileModal.classList.remove('hidden');
                };

                if (securityService.settings.vaultProtectionEnabled && securityService.isLocked) {
                    UIModals.promptVaultUnlock(openProfile);
                } else {
                    openProfile();
                }
            });
        }

        if (closeProfileModalBtn) {
            closeProfileModalBtn.addEventListener('click', () => profileModal.classList.add('hidden'));
        }

        if (profileForm) {
            profileForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const saveBtn = document.getElementById('profileSaveBtn');
                if (saveBtn) saveBtn.textContent = "Saving...";

                const profileData = {
                    full_name: document.getElementById('profileFullName').value.trim(),
                    phone_number: document.getElementById('profilePhone').value.trim(),
                    blood_group: document.getElementById('profileBloodGroup').value,
                    allergies: document.getElementById('profileAllergies').value.trim(),
                    medical_notes: document.getElementById('profileNotes').value.trim()
                };

                const res = await supabaseService.saveProfile(profileData);
                if (saveBtn) saveBtn.textContent = "Save Medical ID";

                if (res.success) {
                    if (profileAlert) {
                        profileAlert.textContent = "✓ Medical ID & Profile saved successfully!";
                        profileAlert.className = "text-xs p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300";
                        profileAlert.classList.remove('hidden');
                        setTimeout(() => {
                            profileAlert.classList.add('hidden');
                            profileModal.classList.add('hidden');
                        }, 1200);
                    }
                    if (typeof onProfileChanged === 'function') onProfileChanged(profileData);
                } else {
                    if (profileAlert) {
                        profileAlert.textContent = res.error?.message || "Failed saving profile.";
                        profileAlert.className = "text-xs p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300";
                        profileAlert.classList.remove('hidden');
                    }
                }
            });
        }
    }

    // =========================================================================
    // 4. CONTACTS MODAL
    // =========================================================================

    static initContactsModal(onContactsChanged) {
        const contactModal = document.getElementById('contactModal');
        const openContactModalBtn = document.getElementById('openContactModalBtn');
        const closeContactModalBtn = document.getElementById('closeContactModalBtn');
        const contactForm = document.getElementById('contactForm');
        const contactAlert = document.getElementById('contactAlert');

        if (openContactModalBtn) {
            openContactModalBtn.addEventListener('click', () => {
                const openContacts = () => {
                    contactForm.reset();
                    if (contactAlert) contactAlert.classList.add('hidden');
                    contactModal.classList.remove('hidden');
                };

                if (securityService.settings.vaultProtectionEnabled && securityService.isLocked) {
                    UIModals.promptVaultUnlock(openContacts);
                } else {
                    openContacts();
                }
            });
        }

        if (closeContactModalBtn) {
            closeContactModalBtn.addEventListener('click', () => contactModal.classList.add('hidden'));
        }

        if (contactForm) {
            contactForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const saveBtn = document.getElementById('saveContactBtn');
                if (saveBtn) saveBtn.textContent = "Saving...";

                const contactData = {
                    name: document.getElementById('contactName').value.trim(),
                    phone_number: document.getElementById('contactPhone').value.trim(),
                    relationship: document.getElementById('contactRelationship').value,
                    is_primary: document.getElementById('contactIsPrimary').checked
                };

                const res = await supabaseService.addContact(contactData);
                if (saveBtn) saveBtn.textContent = "Add Contact";

                if (res.success) {
                    contactModal.classList.add('hidden');
                    if (typeof onContactsChanged === 'function') onContactsChanged();
                } else {
                    if (contactAlert) {
                        contactAlert.textContent = res.error?.message || "Failed adding contact.";
                        contactAlert.classList.remove('hidden');
                    }
                }
            });
        }
    }

    // =========================================================================
    // 5. SUPABASE SETTINGS MODAL
    // =========================================================================

    static initSettingsModal(onSupabaseStatusChanged) {
        const settingsModal = document.getElementById('supabaseSettingsModal');
        const settingsBtn = document.getElementById('supabaseStatusBtn');
        const closeBtn = document.getElementById('closeSupabaseModalBtn');
        const form = document.getElementById('supabaseConfigForm');
        const alertEl = document.getElementById('supabaseConfigAlert');
        const clearBtn = document.getElementById('clearSupabaseConfigBtn');

        if (settingsBtn) {
            settingsBtn.addEventListener('click', () => {
                const urlInput = document.getElementById('supabaseUrlInput');
                const keyInput = document.getElementById('supabaseKeyInput');
                if (urlInput) urlInput.value = supabaseService.supabaseUrl || '';
                if (keyInput) keyInput.value = supabaseService.supabaseAnonKey || '';
                if (alertEl) alertEl.classList.add('hidden');
                settingsModal.classList.remove('hidden');
            });
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', () => settingsModal.classList.add('hidden'));
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (confirm("Disconnect Supabase and switch back to Local Offline mode?")) {
                    supabaseService.clearCredentials();
                    settingsModal.classList.add('hidden');
                    if (typeof onSupabaseStatusChanged === 'function') {
                        onSupabaseStatusChanged(false);
                    }
                }
            });
        }

        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const url = document.getElementById('supabaseUrlInput').value.trim();
                const key = document.getElementById('supabaseKeyInput').value.trim();
                const saveBtn = document.getElementById('saveSupabaseBtn');

                if (saveBtn) saveBtn.textContent = "Connecting...";

                const success = await supabaseService.saveCredentials(url, key);
                if (saveBtn) saveBtn.textContent = "Save & Connect Database";

                if (success) {
                    if (alertEl) {
                        alertEl.textContent = "✓ Connected to Supabase successfully!";
                        alertEl.className = "text-xs p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300";
                        alertEl.classList.remove('hidden');
                        setTimeout(() => {
                            settingsModal.classList.add('hidden');
                        }, 1200);
                    }
                    if (typeof onSupabaseStatusChanged === 'function') {
                        onSupabaseStatusChanged(true);
                    }
                } else {
                    if (alertEl) {
                        alertEl.textContent = "Could not connect. Please check Project URL & Anon Key.";
                        alertEl.className = "text-xs p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300";
                        alertEl.classList.remove('hidden');
                    }
                }
            });
        }
    }

    // =========================================================================
    // 6. MOBILE HOSTING & RUN-ON-PHONE MODAL
    // =========================================================================

    static initMobileModal() {
        const mobileModal = document.getElementById('mobileModal');
        const mobileHostBtn = document.getElementById('mobileHostBtn');
        const closeMobileModalBtn = document.getElementById('closeMobileModalBtn');
        const copyMobileUrlBtn = document.getElementById('copyMobileUrlBtn');
        const copyMacbookUrlBtn = document.getElementById('copyMacbookUrlBtn');
        const mobileUrlDisplay = document.getElementById('mobileUrlDisplay');
        const macbookUrlDisplay = document.getElementById('macbookUrlDisplay');
        const mobileQrImage = document.getElementById('mobileQrImage');

        if (!mobileHostBtn || !mobileModal) return;

        const currentPort = window.location.port ? `:${window.location.port}` : ':8080';
        const protocol = window.location.protocol;
        const macbookUrl = `${protocol}//localhost${currentPort}`;
        
        let lanHost = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
            ? '192.168.1.10'
            : window.location.hostname;
        let mobileUrl = `${protocol}//${lanHost}${currentPort}`;

        const updateMobileModalLinks = (url) => {
            if (macbookUrlDisplay) macbookUrlDisplay.value = macbookUrl;
            if (mobileUrlDisplay) mobileUrlDisplay.value = url;
            if (mobileQrImage) {
                mobileQrImage.src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}`;
            }
        };

        updateMobileModalLinks(mobileUrl);

        fetch('/api/lan-ip')
            .then(res => res.json())
            .then(data => {
                if (data && data.url) {
                    mobileUrl = data.url;
                    updateMobileModalLinks(mobileUrl);
                }
            })
            .catch(() => {});

        mobileHostBtn.addEventListener('click', () => {
            mobileModal.classList.remove('hidden');
        });

        if (closeMobileModalBtn) {
            closeMobileModalBtn.addEventListener('click', () => {
                mobileModal.classList.add('hidden');
            });
        }

        if (copyMacbookUrlBtn && macbookUrlDisplay) {
            copyMacbookUrlBtn.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(macbookUrlDisplay.value);
                    const originalText = copyMacbookUrlBtn.innerHTML;
                    copyMacbookUrlBtn.innerHTML = "<span>✓ Copied!</span>";
                    setTimeout(() => copyMacbookUrlBtn.innerHTML = originalText, 1800);
                } catch {
                    macbookUrlDisplay.select();
                }
            });
        }

        if (copyMobileUrlBtn && mobileUrlDisplay) {
            copyMobileUrlBtn.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(mobileUrlDisplay.value);
                    const originalText = copyMobileUrlBtn.innerHTML;
                    copyMobileUrlBtn.innerHTML = "<span>✓ Copied!</span>";
                    setTimeout(() => copyMobileUrlBtn.innerHTML = originalText, 1800);
                } catch {
                    mobileUrlDisplay.select();
                }
            });
        }
    }

    // =========================================================================
    // 7. MAP TOOLBAR CONTROLS & SEARCH
    // =========================================================================

    static initMapControls(onFilterChanged) {
        // Emergency facility category filters
        document.querySelectorAll('.filter-chip').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.filter-chip').forEach(b => {
                    b.className = "filter-chip px-3 py-1.5 rounded-xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] text-xs font-semibold text-[var(--text-secondary)] hover:text-white transition active:scale-95";
                });
                btn.className = "filter-chip active-filter px-3 py-1.5 rounded-xl bg-blue-600 text-white border border-blue-400 text-xs font-bold transition active:scale-95 shadow-sm";

                const filter = btn.getAttribute('data-filter');
                if (typeof onFilterChanged === 'function') onFilterChanged(filter);
            });
        });

        // Search Radius Dropdown
        const radiusSelect = document.getElementById('radiusSelect');
        if (radiusSelect) {
            radiusSelect.addEventListener('change', (e) => {
                const radius = parseInt(e.target.value, 10);
                emergencyEngine.setSearchRadius(radius);
            });
        }

        // GPS Refresh, Locate Me & Recenter Buttons
        const refreshGpsBtn = document.getElementById('refreshGpsBtn');
        if (refreshGpsBtn) {
            refreshGpsBtn.addEventListener('click', async () => {
                const pos = await emergencyEngine.requestCurrentLocation();
                if (pos) mapService.updateUserPosition(pos, true);
            });
        }

        const headerLocationBtn = document.getElementById('headerLocationBtn');
        if (headerLocationBtn) {
            headerLocationBtn.addEventListener('click', async () => {
                const pos = await emergencyEngine.requestCurrentLocation();
                if (pos) mapService.updateUserPosition(pos, true);
            });
        }

        const handleLocateMe = async () => {
            const followBtnText = document.getElementById('followBtnText');
            const toggleFollowBtn = document.getElementById('toggleFollowBtn');
            mapService.setFollowUser(true);
            if (followBtnText) followBtnText.textContent = "Follow ON";
            if (toggleFollowBtn) {
                toggleFollowBtn.className = "px-2.5 py-1.5 rounded-2xl bg-blue-600/90 text-white border border-blue-400 text-xs font-semibold shadow-xl flex items-center gap-1.5 transition active:scale-95";
            }

            const pos = await emergencyEngine.requestCurrentLocation();
            if (pos) {
                mapService.updateUserPosition(pos, true);
            } else if (emergencyEngine.currentPosition) {
                mapService.recenterUser(emergencyEngine.currentPosition);
            }
        };

        const mapRecenterBtn = document.getElementById('mapRecenterBtn');
        if (mapRecenterBtn) {
            mapRecenterBtn.addEventListener('click', handleLocateMe);
        }

        const mapFloatingLocateBtn = document.getElementById('mapFloatingLocateBtn');
        if (mapFloatingLocateBtn) {
            mapFloatingLocateBtn.addEventListener('click', handleLocateMe);
        }

        // Live Movement Telemetry Controls
        const toggleFollowBtn = document.getElementById('toggleFollowBtn');
        const followBtnText = document.getElementById('followBtnText');
        const toggleSimBtn = document.getElementById('toggleSimBtn');
        const simBtnText = document.getElementById('simBtnText');
        const clearTrailBtn = document.getElementById('clearTrailBtn');

        if (toggleFollowBtn) {
            toggleFollowBtn.addEventListener('click', () => {
                const willFollow = !mapService.followUser;
                mapService.setFollowUser(willFollow);
                if (followBtnText) followBtnText.textContent = willFollow ? "Follow ON" : "Follow OFF";
                toggleFollowBtn.className = willFollow
                    ? "px-2.5 py-1.5 rounded-2xl bg-blue-600/90 text-white border border-blue-400 text-xs font-semibold shadow-xl flex items-center gap-1.5 transition active:scale-95"
                    : "px-2.5 py-1.5 rounded-2xl bg-[var(--bg-secondary)]/95 backdrop-blur-md border border-[var(--border-primary)] text-xs font-semibold text-[var(--text-muted)] hover:text-white transition shadow-xl flex items-center gap-1.5";
            });
        }

        if (toggleSimBtn) {
            toggleSimBtn.addEventListener('click', () => {
                const isRunning = emergencyEngine.toggleMovementSimulation('walk');
                if (simBtnText) simBtnText.textContent = isRunning ? "Stop Sim" : "Simulate Move";
                toggleSimBtn.className = isRunning
                    ? "px-2.5 py-1.5 rounded-2xl bg-amber-600 text-white border border-amber-400 text-xs font-semibold shadow-xl flex items-center gap-1.5 transition active:scale-95 animate-pulse"
                    : "px-2.5 py-1.5 rounded-2xl bg-[var(--bg-secondary)]/95 backdrop-blur-md border border-[var(--border-primary)] text-xs font-semibold text-cyan-400 hover:border-cyan-400 transition shadow-xl flex items-center gap-1.5";
            });
        }

        if (clearTrailBtn) {
            clearTrailBtn.addEventListener('click', () => {
                emergencyEngine.clearMovementTrail();
                mapService.clearTrail();
            });
        }
    }

    // =========================================================================
    // 8. TACTICAL MASTER PIN VAULT & LOCKSCREEN MODALS
    // =========================================================================

    static promptSOSDisarm(onDisarmSuccess) {
        const disarmModal = document.getElementById('sosDisarmModal');
        const alertEl = document.getElementById('disarmPinAlert');
        const dots = document.querySelectorAll('#disarmPinDots .pin-digit-dot');

        if (!disarmModal) {
            if (typeof onDisarmSuccess === 'function') onDisarmSuccess();
            return;
        }

        this.onDisarmSuccessCallback = onDisarmSuccess;
        this.disarmPinBuffer = '';
        if (alertEl) alertEl.classList.add('hidden');
        dots.forEach(d => d.className = 'pin-digit-dot');

        disarmModal.classList.remove('hidden');
        UIRenderer.refreshIcons();
    }

    static promptVaultUnlock(onSuccess) {
        const lockModal = document.getElementById('appLockModal');
        const alertEl = document.getElementById('lockPinAlert');
        const dots = document.querySelectorAll('#lockPinDots .pin-digit-dot');

        if (!lockModal) {
            if (typeof onSuccess === 'function') onSuccess();
            return;
        }

        this.onVaultUnlockCallback = onSuccess;
        this.appPinBuffer = '';
        if (alertEl) alertEl.classList.add('hidden');
        dots.forEach(d => d.className = 'pin-digit-dot');

        lockModal.classList.remove('hidden');
        UIRenderer.refreshIcons();
    }

    static initSecurityVaultModals() {
        // 1. App Lockscreen Keypad Controller
        const lockModal = document.getElementById('appLockModal');
        const lockDots = document.querySelectorAll('#lockPinDots .pin-digit-dot');
        const lockAlert = document.getElementById('lockPinAlert');
        const lockClearBtn = document.getElementById('lockClearBtn');
        const lockBackspaceBtn = document.getElementById('lockBackspaceBtn');
        this.appPinBuffer = '';

        const updateLockDots = () => {
            lockDots.forEach((dot, idx) => {
                if (idx < this.appPinBuffer.length) {
                    dot.className = 'pin-digit-dot filled';
                } else {
                    dot.className = 'pin-digit-dot';
                }
            });
        };

        const handleLockInput = async (digit) => {
            if (this.appPinBuffer.length >= 8) return;
            this.appPinBuffer += digit;
            updateLockDots();

            if (this.appPinBuffer.length >= 4) {
                const res = await securityService.verifyPIN(this.appPinBuffer);
                if (res.success) {
                    securityService.unlockApp();
                    if (typeof this.onVaultUnlockCallback === 'function') {
                        const cb = this.onVaultUnlockCallback;
                        this.onVaultUnlockCallback = null;
                        cb();
                    }
                    this.appPinBuffer = '';
                    updateLockDots();
                    if (lockAlert) lockAlert.classList.add('hidden');
                } else {
                    const card = lockModal.querySelector('div');
                    if (card) {
                        card.classList.add('shake-element');
                        setTimeout(() => card.classList.remove('shake-element'), 450);
                    }
                    if (lockAlert) {
                        lockAlert.textContent = res.message;
                        lockAlert.classList.remove('hidden');
                    }
                    this.appPinBuffer = '';
                    setTimeout(updateLockDots, 200);
                }
            }
        };

        document.querySelectorAll('.pin-key-btn[data-key]').forEach(btn => {
            btn.addEventListener('click', () => {
                const key = btn.getAttribute('data-key');
                handleLockInput(key);
            });
        });

        if (lockClearBtn) {
            lockClearBtn.addEventListener('click', () => {
                this.appPinBuffer = '';
                updateLockDots();
                if (lockAlert) lockAlert.classList.add('hidden');
            });
        }

        if (lockBackspaceBtn) {
            lockBackspaceBtn.addEventListener('click', () => {
                if (this.appPinBuffer.length > 0) {
                    this.appPinBuffer = this.appPinBuffer.slice(0, -1);
                    updateLockDots();
                }
            });
        }

        const emergencyRemovePinBtn = document.getElementById('emergencyRemovePinBtn');
        if (emergencyRemovePinBtn) {
            emergencyRemovePinBtn.addEventListener('click', () => {
                securityService.removePIN();
                if (lockModal) lockModal.classList.add('hidden');
                if (typeof this.onVaultUnlockCallback === 'function') {
                    const cb = this.onVaultUnlockCallback;
                    this.onVaultUnlockCallback = null;
                    cb();
                }
                alert('Password removed completely! App is now unlocked.');
            });
        }

        // 2. SOS Disarm Duress Keypad Controller
        const disarmModal = document.getElementById('sosDisarmModal');
        const disarmDots = document.querySelectorAll('#disarmPinDots .pin-digit-dot');
        const disarmAlert = document.getElementById('disarmPinAlert');
        const disarmCancelBtn = document.getElementById('disarmCancelBtn');
        const disarmBackspaceBtn = document.getElementById('disarmBackspaceBtn');
        this.disarmPinBuffer = '';

        const updateDisarmDots = () => {
            disarmDots.forEach((dot, idx) => {
                if (idx < this.disarmPinBuffer.length) {
                    dot.className = 'pin-digit-dot danger-filled';
                } else {
                    dot.className = 'pin-digit-dot';
                }
            });
        };

        const handleDisarmInput = async (digit) => {
            if (this.disarmPinBuffer.length >= 8) return;
            this.disarmPinBuffer += digit;
            updateDisarmDots();

            if (this.disarmPinBuffer.length >= 4) {
                const res = await securityService.verifyPIN(this.disarmPinBuffer);
                if (res.success) {
                    if (disarmModal) disarmModal.classList.add('hidden');
                    if (typeof this.onDisarmSuccessCallback === 'function') {
                        const cb = this.onDisarmSuccessCallback;
                        this.onDisarmSuccessCallback = null;
                        cb();
                    }
                    this.disarmPinBuffer = '';
                    updateDisarmDots();
                } else {
                    const card = disarmModal.querySelector('div');
                    if (card) {
                        card.classList.add('shake-element');
                        setTimeout(() => card.classList.remove('shake-element'), 450);
                    }
                    if (disarmAlert) {
                        disarmAlert.textContent = "⚠️ " + res.message;
                        disarmAlert.classList.remove('hidden');
                    }
                    this.disarmPinBuffer = '';
                    setTimeout(updateDisarmDots, 200);
                }
            }
        };

        document.querySelectorAll('.pin-key-btn[data-disarm-key]').forEach(btn => {
            btn.addEventListener('click', () => {
                const key = btn.getAttribute('data-disarm-key');
                handleDisarmInput(key);
            });
        });

        if (disarmCancelBtn) {
            disarmCancelBtn.addEventListener('click', () => {
                if (disarmModal) disarmModal.classList.add('hidden');
                this.disarmPinBuffer = '';
                updateDisarmDots();
            });
        }

        if (disarmBackspaceBtn) {
            disarmBackspaceBtn.addEventListener('click', () => {
                if (this.disarmPinBuffer.length > 0) {
                    this.disarmPinBuffer = this.disarmPinBuffer.slice(0, -1);
                    updateDisarmDots();
                }
            });
        }

        const emergencyDisarmWithoutPinBtn = document.getElementById('emergencyDisarmWithoutPinBtn');
        if (emergencyDisarmWithoutPinBtn) {
            emergencyDisarmWithoutPinBtn.addEventListener('click', () => {
                securityService.removePIN();
                if (disarmModal) disarmModal.classList.add('hidden');
                if (typeof this.onDisarmSuccessCallback === 'function') {
                    const cb = this.onDisarmSuccessCallback;
                    this.onDisarmSuccessCallback = null;
                    cb();
                }
                alert('Password removed and SOS canceled!');
            });
        }

        // 3. Security Settings Modal Controller (Force Initial PIN Setup)
        const secVaultBtn = document.getElementById('securityVaultBtn');
        const secModal = document.getElementById('securitySettingsModal');
        const closeSecModalBtn = document.getElementById('closeSecurityModalBtn');
        const toggleAppLock = document.getElementById('toggleAppLock');
        const toggleDisarmPin = document.getElementById('toggleDisarmPin');
        const toggleVaultProtection = document.getElementById('toggleVaultProtection');
        const changePinForm = document.getElementById('changePinForm');
        const changePinAlert = document.getElementById('changePinAlert');
        const currentPinContainer = document.getElementById('currentPinContainer');
        const lockNowBtn = document.getElementById('lockNowBtn');

        const updateSecurityModalView = () => {
            const hasPin = securityService.hasPIN();
            if (toggleAppLock) toggleAppLock.checked = hasPin && securityService.settings.appLockEnabled;
            if (toggleDisarmPin) toggleDisarmPin.checked = hasPin && securityService.settings.disarmPinEnabled;
            if (toggleVaultProtection) toggleVaultProtection.checked = hasPin && securityService.settings.vaultProtectionEnabled;
            if (changePinAlert) changePinAlert.classList.add('hidden');

            if (currentPinContainer) {
                if (hasPin) {
                    currentPinContainer.classList.remove('hidden');
                    const curInput = document.getElementById('currentPinInput');
                    if (curInput) curInput.required = true;
                } else {
                    currentPinContainer.classList.add('hidden');
                    const curInput = document.getElementById('currentPinInput');
                    if (curInput) curInput.required = false;
                }
            }
        };

        if (secVaultBtn && secModal) {
            secVaultBtn.addEventListener('click', () => {
                updateSecurityModalView();
                secModal.classList.remove('hidden');
            });
        }

        if (closeSecModalBtn) {
            closeSecModalBtn.addEventListener('click', () => secModal.classList.add('hidden'));
        }

        const handleSecurityToggle = (toggleEl, settingKey) => {
            if (!toggleEl) return;
            toggleEl.addEventListener('change', (e) => {
                if (e.target.checked && !securityService.hasPIN()) {
                    e.target.checked = false;
                    if (changePinAlert) {
                        changePinAlert.textContent = "Please configure a Master Security PIN below before enabling lock features.";
                        changePinAlert.className = "text-xs p-2.5 rounded-xl bg-amber-950/80 border border-amber-800 text-amber-300";
                        changePinAlert.classList.remove('hidden');
                    }
                    const newPinInput = document.getElementById('newPinInput');
                    if (newPinInput) newPinInput.focus();
                    return;
                }
                securityService.saveSettings({ [settingKey]: e.target.checked });
            });
        };

        handleSecurityToggle(toggleAppLock, 'appLockEnabled');
        handleSecurityToggle(toggleDisarmPin, 'disarmPinEnabled');
        handleSecurityToggle(toggleVaultProtection, 'vaultProtectionEnabled');

        if (changePinForm) {
            changePinForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const cur = document.getElementById('currentPinInput')?.value.trim() || '';
                const newP = document.getElementById('newPinInput').value.trim();
                const confP = document.getElementById('confirmPinInput').value.trim();

                if (securityService.hasPIN()) {
                    const verifyCurrent = await securityService.verifyPIN(cur);
                    if (!verifyCurrent.success) {
                        if (changePinAlert) {
                            changePinAlert.textContent = verifyCurrent.message || "Current PIN is incorrect.";
                            changePinAlert.className = "text-xs p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300";
                            changePinAlert.classList.remove('hidden');
                        }
                        return;
                    }
                }

                if (newP.length < 4 || newP.length > 8) {
                    if (changePinAlert) {
                        changePinAlert.textContent = "New PIN must be between 4 and 8 digits.";
                        changePinAlert.className = "text-xs p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300";
                        changePinAlert.classList.remove('hidden');
                    }
                    return;
                }

                if (newP !== confP) {
                    if (changePinAlert) {
                        changePinAlert.textContent = "New PIN and Confirm PIN do not match.";
                        changePinAlert.className = "text-xs p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300";
                        changePinAlert.classList.remove('hidden');
                    }
                    return;
                }

                try {
                    await securityService.setPIN(newP);
                    changePinForm.reset();
                    updateSecurityModalView();
                    if (changePinAlert) {
                        changePinAlert.textContent = "✓ Master Security PIN configured successfully!";
                        changePinAlert.className = "text-xs p-2.5 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300";
                        changePinAlert.classList.remove('hidden');
                        setTimeout(() => {
                            changePinAlert.classList.add('hidden');
                        }, 2500);
                    }
                } catch (err) {
                    if (changePinAlert) {
                        changePinAlert.textContent = err.message || "Failed to set PIN.";
                        changePinAlert.className = "text-xs p-2.5 rounded-xl bg-red-950/80 border border-red-800 text-red-300";
                        changePinAlert.classList.remove('hidden');
                    }
                }
            });
        }

        if (lockNowBtn) {
            lockNowBtn.addEventListener('click', () => {
                if (!securityService.hasPIN()) {
                    alert('Please create a Master PIN before locking the app.');
                    return;
                }
                if (secModal) secModal.classList.add('hidden');
                securityService.lockApp();
            });
        }

        const removePinPermanentlyBtn = document.getElementById('removePinPermanentlyBtn');
        if (removePinPermanentlyBtn) {
            removePinPermanentlyBtn.addEventListener('click', () => {
                if (confirm('Are you sure you want to completely remove the Master PIN and disable all security locks?')) {
                    securityService.removePIN();
                    updateSecurityModalView();
                    alert('Password has been removed completely! App is now unrestricted.');
                }
            });
        }

        // Initial App Lock check on startup
        if (securityService.settings.appLockEnabled && securityService.hasPIN()) {
            securityService.lockApp();
        }
    }

    // =========================================================================
    // 9. LOCATION SEARCH & CITY PICKER MODAL (XSS SANITIZED)
    // =========================================================================

    static initLocationSearchModal() {
        const modal = document.getElementById('locationSearchModal');
        const openBtn = document.getElementById('searchLocationModalBtn');
        const closeBtn = document.getElementById('closeLocationSearchModalBtn');
        const form = document.getElementById('locationSearchForm');
        const input = document.getElementById('locationSearchInput');
        const resultsContainer = document.getElementById('locationSearchResults');
        const presetBtns = document.querySelectorAll('.quick-city-preset');

        if (!modal) return;

        const openModal = () => {
            modal.classList.remove('hidden');
            if (input) {
                setTimeout(() => input.focus(), 150);
            }
        };

        const closeModal = () => {
            modal.classList.add('hidden');
        };

        if (openBtn) openBtn.addEventListener('click', openModal);
        if (closeBtn) closeBtn.addEventListener('click', closeModal);

        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });

        const performSearch = async (query) => {
            if (!query || !query.trim() || !resultsContainer) return;
            resultsContainer.classList.remove('hidden');
            resultsContainer.innerHTML = `
                <div class="text-center py-4 text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
                    <i data-lucide="loader-2" class="w-4 h-4 animate-spin text-emerald-400"></i>
                    <span>Searching "${escapeHtml(query)}"...</span>
                </div>
            `;
            UIRenderer.refreshIcons();

            try {
                const results = await emergencyEngine.searchLocation(query);
                if (!results || results.length === 0) {
                    resultsContainer.innerHTML = `
                        <div class="p-3 text-center text-xs text-amber-300 bg-amber-950/40 rounded-xl border border-amber-800/50">
                            No locations found for "${escapeHtml(query)}". Try adding city or state name.
                        </div>
                    `;
                    return;
                }

                resultsContainer.innerHTML = results.map((item, idx) => `
                    <button type="button" data-result-idx="${idx}" class="location-search-result-item w-full text-left p-2.5 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-950/40 border border-[var(--border-primary)] hover:border-emerald-500/50 transition flex items-start gap-2.5 group min-h-[44px]">
                        <i data-lucide="map-pin" class="w-4 h-4 text-emerald-400 mt-0.5 flex-shrink-0 group-hover:scale-110 transition-transform"></i>
                        <div class="flex-1 min-w-0">
                            <p class="text-xs font-semibold text-[var(--text-primary)] group-hover:text-emerald-300 truncate">${escapeHtml(item.name.split(',')[0])}</p>
                            <p class="text-[11px] text-[var(--text-muted)] truncate">${escapeHtml(item.name)}</p>
                        </div>
                    </button>
                `).join('');

                UIRenderer.refreshIcons();

                const resultButtons = resultsContainer.querySelectorAll('.location-search-result-item');
                resultButtons.forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const idx = parseInt(btn.dataset.resultIdx, 10);
                        const selected = results[idx];
                        if (selected) {
                            closeModal();
                            const pos = await emergencyEngine.setManualLocation(selected.lat, selected.lng, selected.name);
                            if (pos) {
                                mapService.updateUserPosition(pos, true);
                            }
                        }
                    });
                });
            } catch {
                resultsContainer.innerHTML = `
                    <div class="p-3 text-center text-xs text-red-300 bg-red-950/40 rounded-xl border border-red-800/50">
                        Error searching location. Please check your network connection.
                    </div>
                `;
            }
        };

        if (form && input) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                performSearch(input.value);
            });
        }

        presetBtns.forEach(pBtn => {
            pBtn.addEventListener('click', () => {
                const city = pBtn.dataset.presetCity;
                if (input) input.value = city;
                performSearch(city);
            });
        });
    }
}
