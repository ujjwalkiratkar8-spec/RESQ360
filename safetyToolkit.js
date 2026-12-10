// ============================================================================
// ResQ360 - Tactical Safety Toolkit (js/safetyToolkit.js)
// Guardian Timer, Shake-to-SOS, Offline First-Aid & CPR Metronome,
// Fake Incoming Call, Evidence Recorder, Share Location & Offline SOS Queue
// ============================================================================

import { escapeHtml } from './uiRenderer.js';
import { supabaseService } from '../supabaseClient.js';

export class SafetyToolkit {
    constructor() {
        this.triggerSOSCallback = null;
        this.getPositionCallback = null;
        
        // Guardian Timer State
        this.guardianTimerInterval = null;
        this.guardianOverdueInterval = null;
        this.guardianAudioCtx = null;
        
        // Shake-to-SOS State
        this.shakeEnabled = false;
        this.shakeType = 'police';
        this.shakeTimestamps = [];
        this.lastShakeX = null;
        this.lastShakeY = null;
        this.lastShakeZ = null;
        this.motionListenerAttached = false;
        
        // Metronome State (CPR)
        this.metronomeInterval = null;
        this.metronomeAudioCtx = null;
        this.isMetronomeRunning = false;
        this.metronomeBpm = 110;
        
        // Fake Call State
        this.fakeCallTimer = null;
        this.fakeCallAudioCtx = null;
        this.fakeCallRingtoneInterval = null;
        this.fakeCallActiveTimer = null;
        this.fakeCallSeconds = 0;
        
        // Evidence Recorder State
        this.mediaRecorder = null;
        this.audioChunks = [];
        this.isRecordingAudio = false;
        this.recordStartTime = null;
        this.recordTimerInterval = null;
        this.recordedAudioBlob = null;
        this.recordedAudioUrl = null;
    }

    init({ triggerSOS, getPosition }) {
        this.triggerSOSCallback = triggerSOS;
        this.getPositionCallback = getPosition;

        this.loadSettings();
        this.injectToolkitDOM();
        this.initGuardianTimer();
        this.initShakeDetection();
        this.initOfflineQueueListener();
    }

    loadSettings() {
        try {
            this.shakeEnabled = localStorage.getItem('resq360_shake_enabled') === 'true';
            this.shakeType = localStorage.getItem('resq360_shake_type') || 'police';
            this.autoRecordSOS = localStorage.getItem('resq360_auto_record_sos') === 'true';
        } catch {
            this.shakeEnabled = false;
            this.shakeType = 'police';
            this.autoRecordSOS = false;
        }
    }

    // =========================================================================
    // DOM INJECTION & PANEL CONTROLLER
    // =========================================================================

    injectToolkitDOM() {
        if (document.getElementById('safetyToolkitBtn')) return;

        // 1. Floating Toolkit Launch Button (44px min tap target)
        const floatBtn = document.createElement('button');
        floatBtn.id = 'safetyToolkitBtn';
        floatBtn.title = 'Safety Toolkit (Guardian Timer, First Aid, Fake Call, Recorder)';
        floatBtn.className = 'fixed bottom-20 right-4 z-40 flex items-center gap-2 px-3.5 py-2.5 rounded-2xl glass-panel border border-[var(--border-highlight)] text-[var(--text-primary)] hover:border-emerald-500 font-bold text-xs shadow-2xl transition-all hover:scale-105 active:scale-95 cursor-pointer min-h-[44px] min-w-[44px]';
        floatBtn.innerHTML = `
            <span class="text-base">🧰</span>
            <span class="font-mono tracking-wider">TOOLKIT</span>
            <span id="toolkitQueuedBadge" class="hidden text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold">0</span>
        `;
        document.body.appendChild(floatBtn);

        // 2. Full Safety Toolkit Modal Panel
        const modal = document.createElement('div');
        modal.id = 'safetyToolkitModal';
        modal.className = 'modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 hidden';
        modal.innerHTML = `
            <div class="modal-card glass-panel w-full max-w-2xl max-h-[90vh] rounded-3xl p-5 sm:p-6 relative border border-[var(--border-primary)] shadow-2xl flex flex-col space-y-4 overflow-hidden">
                
                <!-- Header -->
                <div class="flex items-center justify-between pb-3 border-b border-[var(--border-primary)] flex-shrink-0">
                    <div class="flex items-center gap-2.5">
                        <div class="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                            <span class="text-xl">🧰</span>
                        </div>
                        <div>
                            <h2 class="text-base sm:text-lg font-black text-[var(--text-primary)] leading-tight">TACTICAL SAFETY TOOLKIT</h2>
                            <p class="text-xs text-[var(--text-secondary)]">Offline First-Aid, Guardian Check-In, Discretion Tools</p>
                        </div>
                    </div>
                    <button type="button" id="closeSafetyToolkitBtn" class="p-2 rounded-xl text-[var(--text-muted)] hover:text-white hover:bg-white/10 transition min-h-[44px] min-w-[44px] flex items-center justify-center">
                        <i data-lucide="x" class="w-5 h-5"></i>
                    </button>
                </div>

                <!-- Navigation Tabs (44px min tap targets, scrollable on mobile) -->
                <div class="flex items-center gap-1.5 overflow-x-auto pb-1 flex-shrink-0 scrollbar-none border-b border-[var(--border-primary)]">
                    <button type="button" data-toolkit-tab="guardian" class="toolkit-tab-btn active-tab px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[44px]">
                        ⏱️ Guardian Timer
                    </button>
                    <button type="button" data-toolkit-tab="shake" class="toolkit-tab-btn px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[44px]">
                        📳 Shake-to-SOS
                    </button>
                    <button type="button" data-toolkit-tab="firstaid" class="toolkit-tab-btn px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[44px]">
                        🩺 First-Aid & CPR
                    </button>
                    <button type="button" data-toolkit-tab="fakecall" class="toolkit-tab-btn px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[44px]">
                        📞 Fake Call
                    </button>
                    <button type="button" data-toolkit-tab="recorder" class="toolkit-tab-btn px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[44px]">
                        🎙️ Evidence Audio
                    </button>
                    <button type="button" data-toolkit-tab="share" class="toolkit-tab-btn px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition min-h-[44px]">
                        📍 Share Location
                    </button>
                </div>

                <!-- Tab Content Body (Scrollable) -->
                <div id="toolkitContentBody" class="flex-1 overflow-y-auto space-y-4 pr-1">
                    <!-- Populated dynamically -->
                </div>

            </div>
        `;
        document.body.appendChild(modal);

        // 3. Inject Full-Screen Fake Call Overlay Screen
        const fakeCallOverlay = document.createElement('div');
        fakeCallOverlay.id = 'fakeCallOverlay';
        fakeCallOverlay.className = 'fixed inset-0 z-[120] bg-black text-white flex flex-col justify-between p-8 hidden';
        fakeCallOverlay.innerHTML = `
            <!-- Top Caller Details -->
            <div class="flex flex-col items-center mt-12 space-y-2">
                <div class="w-24 h-24 rounded-full bg-slate-800 border-2 border-slate-600 flex items-center justify-center text-4xl shadow-2xl">
                    👤
                </div>
                <h2 id="fakeCallerNameDisplay" class="text-2xl font-black tracking-wide">Police Dispatch</h2>
                <p id="fakeCallStateText" class="text-sm text-slate-400 font-mono">Incoming Call...</p>
                <p id="fakeCallTimerDisplay" class="text-lg font-mono text-emerald-400 font-bold hidden">00:00</p>
            </div>

            <!-- In-Call Mock Controls (Hidden until answered) -->
            <div id="fakeCallMockPad" class="grid grid-cols-3 gap-6 max-w-xs mx-auto text-center hidden">
                <div class="p-3 rounded-2xl bg-white/10 text-xs font-semibold">🎙️ Mute</div>
                <div class="p-3 rounded-2xl bg-white/10 text-xs font-semibold">🔢 Keypad</div>
                <div class="p-3 rounded-2xl bg-white/10 text-xs font-semibold">🔊 Speaker</div>
            </div>

            <!-- Bottom Actions -->
            <div class="pb-10 flex items-center justify-around w-full max-w-sm mx-auto">
                <button type="button" id="fakeCallDeclineBtn" class="flex flex-col items-center gap-2 group cursor-pointer">
                    <div class="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center text-2xl shadow-xl transition active:scale-95">
                        ✕
                    </div>
                    <span class="text-xs font-bold text-red-300">Decline</span>
                </button>

                <button type="button" id="fakeCallAcceptBtn" class="flex flex-col items-center gap-2 group cursor-pointer">
                    <div class="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 flex items-center justify-center text-2xl shadow-xl transition active:scale-95 animate-bounce">
                        📞
                    </div>
                    <span class="text-xs font-bold text-emerald-300">Accept</span>
                </button>
            </div>
        `;
        document.body.appendChild(fakeCallOverlay);

        // Bind Float & Close buttons
        floatBtn.addEventListener('click', () => {
            modal.classList.remove('hidden');
            this.renderTab('guardian');
            if (window.lucide) window.lucide.createIcons();
        });

        const closeBtn = document.getElementById('closeSafetyToolkitBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
        }

        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.classList.add('hidden');
        });

        // Tab click delegation
        modal.querySelectorAll('.toolkit-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                modal.querySelectorAll('.toolkit-tab-btn').forEach(b => b.classList.remove('active-tab', 'bg-emerald-600', 'text-white'));
                btn.classList.add('active-tab', 'bg-emerald-600', 'text-white');
                const tabKey = btn.getAttribute('data-toolkit-tab');
                this.renderTab(tabKey);
                if (window.lucide) window.lucide.createIcons();
            });
        });

        this.bindFakeCallOverlay();
    }

    renderTab(tabKey) {
        const body = document.getElementById('toolkitContentBody');
        if (!body) return;

        switch (tabKey) {
            case 'guardian':
                this.renderGuardianTab(body);
                break;
            case 'shake':
                this.renderShakeTab(body);
                break;
            case 'firstaid':
                this.renderFirstAidTab(body);
                break;
            case 'fakecall':
                this.renderFakeCallTab(body);
                break;
            case 'recorder':
                this.renderRecorderTab(body);
                break;
            case 'share':
                this.renderShareTab(body);
                break;
            default:
                this.renderGuardianTab(body);
        }
    }

    // =========================================================================
    // FEATURE A: GUARDIAN TIMER (15/30/60m with 30s Overdue Alarm)
    // =========================================================================

    initGuardianTimer() {
        // Recover state on page load/refresh
        this.checkGuardianTimerState();

        // Check on visibilitychange (e.g. phone screen unlock / tab switch)
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                this.checkGuardianTimerState();
            }
        });

        setInterval(() => this.checkGuardianTimerState(), 1000);
    }

    checkGuardianTimerState() {
        const active = localStorage.getItem('resq360_guardian_timer_active') === 'true';
        const target = parseInt(localStorage.getItem('resq360_guardian_timer_target') || '0', 10);
        if (!active || !target) return;

        const now = Date.now();
        const diffMs = target - now;

        const displayEl = document.getElementById('guardianTimeRemaining');
        if (displayEl && diffMs > 0) {
            const mins = Math.floor(diffMs / 60000);
            const secs = Math.floor((diffMs % 60000) / 1000);
            displayEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }

        // Timer Expired -> Trigger 30-second "Are you OK?" Emergency Alarm
        if (diffMs <= 0 && !this.guardianOverdueInterval) {
            this.startGuardianOverdueAlarm();
        }
    }

    startGuardianOverdueAlarm() {
        const modal = document.getElementById('safetyToolkitModal');
        if (modal) modal.classList.remove('hidden');
        this.renderTab('guardian');

        let secondsLeft = 30;
        this.playGuardianAlertSound();

        this.guardianOverdueInterval = setInterval(() => {
            secondsLeft--;
            this.playGuardianAlertSound();

            const alertCountEl = document.getElementById('guardianAlarmCountdownNum');
            if (alertCountEl) alertCountEl.textContent = secondsLeft;

            if (secondsLeft <= 0) {
                this.stopGuardianOverdueAlarm();
                this.disarmGuardianTimer();
                // Trigger Medical/SOS alert automatically
                if (typeof this.triggerSOSCallback === 'function') {
                    this.triggerSOSCallback('medical');
                }
            }
        }, 1000);
    }

    playGuardianAlertSound() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            if (!this.guardianAudioCtx || this.guardianAudioCtx.state === 'closed') {
                this.guardianAudioCtx = new AudioCtx();
            }
            if (this.guardianAudioCtx.state === 'suspended') {
                this.guardianAudioCtx.resume().catch(() => {});
            }

            const osc = this.guardianAudioCtx.createOscillator();
            const gain = this.guardianAudioCtx.createGain();
            osc.type = 'square';
            osc.frequency.setValueAtTime(800, this.guardianAudioCtx.currentTime);
            osc.frequency.setValueAtTime(1000, this.guardianAudioCtx.currentTime + 0.15);
            gain.gain.setValueAtTime(0.3, this.guardianAudioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.guardianAudioCtx.currentTime + 0.3);
            osc.connect(gain);
            gain.connect(this.guardianAudioCtx.destination);
            osc.start();
            osc.stop(this.guardianAudioCtx.currentTime + 0.3);
        } catch {}
    }

    stopGuardianOverdueAlarm() {
        if (this.guardianOverdueInterval) {
            clearInterval(this.guardianOverdueInterval);
            this.guardianOverdueInterval = null;
        }
        if (this.guardianAudioCtx) {
            try { this.guardianAudioCtx.close(); } catch {}
            this.guardianAudioCtx = null;
        }
    }

    armGuardianTimer(minutes) {
        const target = Date.now() + (minutes * 60 * 1000);
        localStorage.setItem('resq360_guardian_timer_active', 'true');
        localStorage.setItem('resq360_guardian_timer_target', String(target));
        localStorage.setItem('resq360_guardian_timer_duration', String(minutes));
        this.renderTab('guardian');
    }

    disarmGuardianTimer() {
        this.stopGuardianOverdueAlarm();
        localStorage.removeItem('resq360_guardian_timer_active');
        localStorage.removeItem('resq360_guardian_timer_target');
        this.renderTab('guardian');
    }

    renderGuardianTab(container) {
        const active = localStorage.getItem('resq360_guardian_timer_active') === 'true';
        const target = parseInt(localStorage.getItem('resq360_guardian_timer_target') || '0', 10);
        const duration = localStorage.getItem('resq360_guardian_timer_duration') || '15';
        const isOverdue = active && target && Date.now() >= target;

        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2">
                    <div class="flex items-center gap-2">
                        <span class="text-xl">⏱️</span>
                        <div>
                            <h3 class="text-sm font-bold text-[var(--text-primary)]">Guardian Safety Check-In Timer</h3>
                            <p class="text-xs text-[var(--text-secondary)]">Automatically initiates an alarm and emergency SOS if you don't check in safely.</p>
                        </div>
                    </div>
                </div>

                ${isOverdue ? `
                    <div class="p-5 rounded-2xl bg-red-950/80 border-2 border-red-500 text-center space-y-3 animate-pulse">
                        <div class="text-3xl">⚠️</div>
                        <h4 class="text-lg font-black text-white">ARE YOU OK? CHECK-IN OVERDUE!</h4>
                        <p class="text-xs text-red-200">
                            Auto-SOS emergency dispatch triggers in <span id="guardianAlarmCountdownNum" class="font-mono font-bold text-xl text-white">30</span> seconds unless you tap below.
                        </p>
                        <button type="button" id="guardianImSafeBtn" class="w-full py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-base shadow-2xl transition active:scale-95 cursor-pointer min-h-[48px]">
                            ✓ I AM SAFE (DISARM SOS)
                        </button>
                    </div>
                ` : active ? `
                    <div class="p-6 rounded-2xl bg-[var(--bg-card-subtle)] border border-emerald-500/40 text-center space-y-4">
                        <div class="flex items-center justify-center gap-2 text-emerald-400 font-mono text-xs font-bold uppercase">
                            <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                            Guardian Active • ${duration} Minute Session
                        </div>
                        <div class="text-4xl sm:text-5xl font-mono font-black text-white" id="guardianTimeRemaining">
                            --:--
                        </div>
                        <button type="button" id="guardianImSafeBtn" class="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow transition active:scale-95 cursor-pointer min-h-[44px]">
                            ✓ I'm Safe (Disarm Check-In)
                        </button>
                    </div>
                ` : `
                    <div class="space-y-3">
                        <label class="block text-xs font-semibold text-[var(--text-secondary)]">Select Check-in Duration:</label>
                        <div class="grid grid-cols-3 gap-2.5">
                            <button type="button" data-guardian-arm="15" class="py-3 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                                15 Minutes
                            </button>
                            <button type="button" data-guardian-arm="30" class="py-3 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                                30 Minutes
                            </button>
                            <button type="button" data-guardian-arm="60" class="py-3 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                                60 Minutes
                            </button>
                        </div>
                    </div>
                `}

                <!-- Browser Background Throttling Notice -->
                <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 space-y-1">
                    <div class="font-bold flex items-center gap-1.5">
                        <span>ℹ️</span> Mobile Background Throttling Notice:
                    </div>
                    <p class="text-[11px] text-amber-200/90 leading-relaxed">
                        Smartphones (iOS Safari and Android Chrome) intentionally throttle or pause JavaScript timers when the screen is locked to save battery. The timer timestamp is preserved and verifies immediately when you unlock your phone or return to this app.
                    </p>
                </div>
            </div>
        `;

        const imSafeBtn = container.querySelector('#guardianImSafeBtn');
        if (imSafeBtn) {
            imSafeBtn.addEventListener('click', () => this.disarmGuardianTimer());
        }

        container.querySelectorAll('[data-guardian-arm]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mins = parseInt(btn.getAttribute('data-guardian-arm'), 10);
                this.armGuardianTimer(mins);
            });
        });
    }

    // =========================================================================
    // FEATURE B: SHAKE-TO-SOS (3 Hard Shakes in ~1.5s with iOS Handshake)
    // =========================================================================

    initShakeDetection() {
        if (!this.shakeEnabled) return;
        this.attachMotionListener();
    }

    async requestMotionPermission() {
        if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
            try {
                const response = await DeviceMotionEvent.requestPermission();
                return response === 'granted';
            } catch (err) {
                console.warn('Motion permission request failed:', err);
                return false;
            }
        }
        return true;
    }

    attachMotionListener() {
        if (this.motionListenerAttached || typeof window === 'undefined') return;

        let lastTime = Date.now();

        window.addEventListener('devicemotion', (event) => {
            if (!this.shakeEnabled) return;

            const now = Date.now();
            if ((now - lastTime) < 80) return; // Sample every 80ms
            lastTime = now;

            const acc = event.acceleration || event.accelerationIncludingGravity;
            if (!acc) return;

            const x = acc.x || 0;
            const y = acc.y || 0;
            const z = acc.z || 0;

            if (this.lastShakeX !== null) {
                const deltaX = Math.abs(x - this.lastShakeX);
                const deltaY = Math.abs(y - this.lastShakeY);
                const deltaZ = Math.abs(z - this.lastShakeZ);
                const speed = deltaX + deltaY + deltaZ;

                // Threshold filter: Walking produces 8-15 m/s². A vigorous shake generates > 24 m/s²
                if (speed > 24) {
                    this.shakeTimestamps.push(now);
                    // Filter window: Keep shakes within the last 1500ms (1.5s)
                    this.shakeTimestamps = this.shakeTimestamps.filter(t => (now - t) <= 1500);

                    if (this.shakeTimestamps.length >= 3) {
                        this.shakeTimestamps = [];
                        if (typeof navigator !== 'undefined' && navigator.vibrate) {
                            navigator.vibrate([200, 100, 200]);
                        }
                        console.log(`[ResQ360] Shake-to-SOS triggered for ${this.shakeType}!`);
                        if (typeof this.triggerSOSCallback === 'function') {
                            this.triggerSOSCallback(this.shakeType);
                        }
                    }
                }
            }

            this.lastShakeX = x;
            this.lastShakeY = y;
            this.lastShakeZ = z;
        });

        this.motionListenerAttached = true;
    }

    renderShakeTab(container) {
        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2">
                    <div class="flex items-center gap-2">
                        <span class="text-xl">📳</span>
                        <div>
                            <h3 class="text-sm font-bold text-[var(--text-primary)]">Shake-to-SOS Gesture</h3>
                            <p class="text-xs text-[var(--text-secondary)]">Trigger an emergency alert by shaking your phone firmly 3 times in 1.5 seconds.</p>
                        </div>
                    </div>
                </div>

                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-3">
                    <div class="flex items-center justify-between">
                        <div>
                            <h4 class="text-xs font-bold text-[var(--text-primary)]">Enable Shake-to-SOS</h4>
                            <p class="text-[11px] text-[var(--text-muted)]">Filters out normal walking and steps.</p>
                        </div>
                        <label class="relative inline-flex items-center cursor-pointer">
                            <input type="checkbox" id="shakeToggleInput" ${this.shakeEnabled ? 'checked' : ''} class="sr-only peer">
                            <div class="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                        </label>
                    </div>

                    <div class="pt-3 border-t border-[var(--border-primary)]">
                        <label class="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">Emergency Type on Shake:</label>
                        <select id="shakeTypeSelect" class="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-emerald-500 font-semibold cursor-pointer">
                            <option value="police" ${this.shakeType === 'police' ? 'selected' : ''}>👮 Police SOS (Default)</option>
                            <option value="fire" ${this.shakeType === 'fire' ? 'selected' : ''}>🚒 Fire Brigade SOS</option>
                            <option value="medical" ${this.shakeType === 'medical' ? 'selected' : ''}>🏥 Medical / Ambulance SOS</option>
                        </select>
                    </div>
                </div>

                <div class="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300">
                    <span class="font-bold">📱 iOS Safari Note:</span> Apple devices require one-time user authorization for device motion sensors. Toggling the switch above will prompt the standard iOS permission dialog.
                </div>
            </div>
        `;

        const toggle = container.querySelector('#shakeToggleInput');
        const typeSelect = container.querySelector('#shakeTypeSelect');

        if (toggle) {
            toggle.addEventListener('change', async (e) => {
                if (e.target.checked) {
                    const granted = await this.requestMotionPermission();
                    if (granted) {
                        this.shakeEnabled = true;
                        localStorage.setItem('resq360_shake_enabled', 'true');
                        this.attachMotionListener();
                    } else {
                        e.target.checked = false;
                        this.shakeEnabled = false;
                        localStorage.setItem('resq360_shake_enabled', 'false');
                        alert('Motion access was denied. You can re-enable it in device browser settings.');
                    }
                } else {
                    this.shakeEnabled = false;
                    localStorage.setItem('resq360_shake_enabled', 'false');
                }
            });
        }

        if (typeSelect) {
            typeSelect.addEventListener('change', (e) => {
                this.shakeType = e.target.value;
                localStorage.setItem('resq360_shake_type', this.shakeType);
            });
        }
    }

    // =========================================================================
    // FEATURE C: OFFLINE FIRST-AID GUIDE & 100-120 BPM CPR METRONOME
    // =========================================================================

    toggleMetronome() {
        if (this.isMetronomeRunning) {
            this.stopMetronome();
        } else {
            this.startMetronome();
        }
    }

    startMetronome() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            if (!this.metronomeAudioCtx || this.metronomeAudioCtx.state === 'closed') {
                this.metronomeAudioCtx = new AudioCtx();
            }
            if (this.metronomeAudioCtx.state === 'suspended') {
                this.metronomeAudioCtx.resume().catch(() => {});
            }

            const intervalMs = (60 / this.metronomeBpm) * 1000;
            this.isMetronomeRunning = true;

            const playClick = () => {
                if (!this.isMetronomeRunning || !this.metronomeAudioCtx) return;
                const osc = this.metronomeAudioCtx.createOscillator();
                const gain = this.metronomeAudioCtx.createGain();
                osc.frequency.setValueAtTime(900, this.metronomeAudioCtx.currentTime);
                gain.gain.setValueAtTime(0.3, this.metronomeAudioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, this.metronomeAudioCtx.currentTime + 0.05);
                osc.connect(gain);
                gain.connect(this.metronomeAudioCtx.destination);
                osc.start();
                osc.stop(this.metronomeAudioCtx.currentTime + 0.05);

                const pulseDot = document.getElementById('cprPulseDot');
                if (pulseDot) {
                    pulseDot.classList.add('scale-150', 'bg-red-400');
                    setTimeout(() => pulseDot.classList.remove('scale-150', 'bg-red-400'), 100);
                }
            };

            playClick();
            this.metronomeInterval = setInterval(playClick, intervalMs);

            const btn = document.getElementById('toggleMetronomeBtn');
            if (btn) {
                btn.textContent = `⏹️ Stop CPR Metronome (${this.metronomeBpm} BPM)`;
                btn.className = "w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow transition active:scale-95 cursor-pointer min-h-[44px]";
            }
        } catch (e) {
            console.warn("Metronome start failed:", e);
        }
    }

    stopMetronome() {
        this.isMetronomeRunning = false;
        if (this.metronomeInterval) {
            clearInterval(this.metronomeInterval);
            this.metronomeInterval = null;
        }
        if (this.metronomeAudioCtx) {
            try { this.metronomeAudioCtx.close(); } catch {}
            this.metronomeAudioCtx = null;
        }
        const btn = document.getElementById('toggleMetronomeBtn');
        if (btn) {
            btn.textContent = `▶️ Start CPR Beat Metronome (${this.metronomeBpm} BPM)`;
            btn.className = "w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow transition active:scale-95 cursor-pointer min-h-[44px]";
        }
    }

    renderFirstAidTab(container) {
        const guides = [
            {
                title: "1. CPR (Cardiopulmonary Resuscitation)",
                badge: "Adult / Child",
                hasMetronome: true,
                steps: [
                    "Check responsiveness and breathing: tap shoulders and shout loudly.",
                    "If unresponsive with no normal breathing, Call 112 / 108 immediately.",
                    "Place hands in the center of the chest (lower half of sternum).",
                    "Push hard and fast: 100 to 120 compressions per minute (use metronome below).",
                    "Compress 2 to 2.4 inches (5 to 6 cm) deep. Allow full chest recoil after each push.",
                    "Give 30 chest compressions followed by 2 gentle rescue breaths (if trained)."
                ]
            },
            {
                title: "2. Severe Bleeding & Hemorrhage Control",
                badge: "Trauma Care",
                steps: [
                    "Call 112 / 108 immediately.",
                    "Apply direct, firm pressure over the bleeding site with a clean cloth or gauze.",
                    "Do NOT lift the cloth to check: add more layers if blood soaks through.",
                    "For deep limb wounds with spurting arterial blood, apply a commercial or improvised tourniquet 2 to 3 inches above the wound (never over a joint).",
                    "Tighten until bleeding ceases. Note exact application time on victim's forehead."
                ]
            },
            {
                title: "3. Choking Relief (Adult & Infant)",
                badge: "Airway Obstruction",
                steps: [
                    "Adult: Give 5 sharp back blows between shoulder blades with heel of hand.",
                    "If still blocked, perform 5 abdominal thrusts (Heimlich maneuver) inward & upward above navel.",
                    "Infant (<1 yr): Lay infant face-down along forearm supporting jaw. Give 5 back blows.",
                    "Turn infant face-up: give 5 gentle chest compressions using 2 fingers.",
                    "Never perform blind finger sweeps in mouth."
                ]
            },
            {
                title: "4. Thermal Burns & Scalds",
                badge: "Burn Care",
                steps: [
                    "Cool burn immediately under cool, clean running tap water for 20 minutes.",
                    "Do NOT use ice, freezing water, toothpaste, butter, or oil.",
                    "Carefully remove rings, watches, and tight clothing before swelling begins.",
                    "Cover loosely with sterile non-adherent dressing or clean plastic wrap."
                ]
            },
            {
                title: "5. Heart Attack Recognition & First Aid",
                badge: "Cardiovascular",
                steps: [
                    "Symptoms: crushing chest pressure, pain radiating to left arm/jaw, sweating, shortness of breath.",
                    "Call 112 / 108 immediately.",
                    "Help victim sit in a comfortable semi-reclined 'W' position with knees bent.",
                    "Loosen tight collar, belt, and clothing.",
                    "If victim is conscious and has no allergy or stomach ulcers, offer one 300mg chewable aspirin."
                ]
            },
            {
                title: "6. Stroke (FAST Assessment)",
                badge: "Neurological",
                steps: [
                    "F (Face): Ask to smile. Does one side of the face droop?",
                    "A (Arms): Ask to raise both arms. Does one arm drift downward?",
                    "S (Speech): Ask to repeat a simple sentence. Is speech slurred or strange?",
                    "T (Time): Call 112 / 108 immediately! Note the exact time symptoms started for tPA eligibility."
                ]
            },
            {
                title: "7. Seizures & Convulsions",
                badge: "Neurological",
                steps: [
                    "Protect head: cushion with soft folded clothing or pillow.",
                    "Clear nearby sharp objects, furniture, and hazards.",
                    "Do NOT hold the person down or restrain their limbs.",
                    "NEVER place any object, finger, or spoon in their mouth.",
                    "Once convulsions stop, turn them gently into the lateral recovery position."
                ]
            },
            {
                title: "8. Snakebite Emergency Protocol",
                badge: "Nagpur & Rural MH",
                steps: [
                    "Call 112 / 108 immediately. Keep victim strictly calm and motionless.",
                    "Immobilize the bitten limb with a splint at heart level (movement speeds venom absorption).",
                    "Remove constricting rings and jewelry immediately before swelling.",
                    "DO NOT cut the wound, suck venom, apply ice, or use tight tourniquets.",
                    "Transport immediately to AIIMS, GMC, or civil hospital for Polyvalent Anti-Snake Venom (ASV)."
                ]
            },
            {
                title: "9. Heatstroke (Nagpur Summer Exertion)",
                badge: "Hyperthermia > 40°C",
                steps: [
                    "Move victim to an air-conditioned or shaded, well-ventilated spot.",
                    "Rapid aggressive cooling: spray with cool water and fan continuously.",
                    "Place cold wet towels or ice packs on neck, armpits, and groin.",
                    "Offer cool water ONLY if conscious and alert. Call 108 immediately."
                ]
            },
            {
                title: "10. Road Accident & Good Samaritan Rights",
                badge: "Legal Protection",
                steps: [
                    "Scene safety: park with hazard lights, set warning triangles before entering road.",
                    "Do NOT move an unconscious victim unless danger of explosion or oncoming traffic (protect cervical spine).",
                    "Call 112 / 108 immediately and state exact location and number of injured.",
                    "Legal Protection: Under the Supreme Court of India Good Samaritan Guidelines, citizens assisting accident victims are protected from police interrogation, civil liability, hospital deposit demands, or court appearances."
                ]
            }
        ];

        container.innerHTML = `
            <div class="space-y-3">
                <div class="p-3.5 rounded-2xl bg-red-950/40 border border-red-800 text-xs text-red-200">
                    <span class="font-bold">🚨 Rule #1:</span> Always call <strong>112</strong> or <strong>108</strong> before initiating first aid.
                    <p class="text-[11px] text-red-300/80 mt-1">
                        ⚠️ Notice: This guide provides critical rapid guidance and is not a substitute for formal certified medical or CPR training.
                    </p>
                </div>

                <div class="space-y-3">
                    ${guides.map((g, idx) => `
                        <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2.5">
                            <div class="flex items-center justify-between gap-2">
                                <h4 class="text-xs font-black text-[var(--text-primary)]">${escapeHtml(g.title)}</h4>
                                <span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-bold whitespace-nowrap">
                                    ${escapeHtml(g.badge)}
                                </span>
                            </div>

                            ${g.hasMetronome ? `
                                <div class="p-3 rounded-xl bg-black/40 border border-[var(--border-primary)] space-y-2">
                                    <div class="flex items-center justify-between">
                                        <div class="flex items-center gap-2">
                                            <div id="cprPulseDot" class="w-3 h-3 rounded-full bg-emerald-500 transition-transform"></div>
                                            <span class="text-[11px] font-mono text-[var(--text-secondary)] font-bold">CPR Rhythm: 110 Compressions/min</span>
                                        </div>
                                    </div>
                                    <button type="button" id="toggleMetronomeBtn" class="w-full py-2.5 rounded-xl ${this.isMetronomeRunning ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'} text-white font-bold text-xs shadow transition active:scale-95 cursor-pointer min-h-[44px]">
                                        ${this.isMetronomeRunning ? `⏹️ Stop CPR Metronome (${this.metronomeBpm} BPM)` : `▶️ Start CPR Beat Metronome (${this.metronomeBpm} BPM)`}
                                    </button>
                                </div>
                            ` : ''}

                            <ul class="text-xs text-[var(--text-secondary)] space-y-1.5 list-disc list-inside">
                                ${g.steps.map(s => `<li class="leading-relaxed">${escapeHtml(s)}</li>`).join('')}
                            </ul>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;

        const metronomeBtn = container.querySelector('#toggleMetronomeBtn');
        if (metronomeBtn) {
            metronomeBtn.addEventListener('click', () => this.toggleMetronome());
        }
    }

    // =========================================================================
    // FEATURE D: FAKE INCOMING CALL (Full Screen, Custom Caller, Delay, Ringtone)
    // =========================================================================

    bindFakeCallOverlay() {
        const overlay = document.getElementById('fakeCallOverlay');
        const acceptBtn = document.getElementById('fakeCallAcceptBtn');
        const declineBtn = document.getElementById('fakeCallDeclineBtn');
        const timerDisplay = document.getElementById('fakeCallTimerDisplay');
        const stateText = document.getElementById('fakeCallStateText');
        const mockPad = document.getElementById('fakeCallMockPad');

        if (acceptBtn) {
            acceptBtn.addEventListener('click', () => {
                this.stopRingtone();
                acceptBtn.classList.add('hidden');
                if (stateText) stateText.textContent = "Connected • 00:00";
                if (timerDisplay) {
                    timerDisplay.classList.remove('hidden');
                    timerDisplay.textContent = "00:00";
                }
                if (mockPad) mockPad.classList.remove('hidden');

                this.fakeCallSeconds = 0;
                this.fakeCallActiveTimer = setInterval(() => {
                    this.fakeCallSeconds++;
                    const m = String(Math.floor(this.fakeCallSeconds / 60)).padStart(2, '0');
                    const s = String(this.fakeCallSeconds % 60).padStart(2, '0');
                    if (timerDisplay) timerDisplay.textContent = `${m}:${s}`;
                    if (stateText) stateText.textContent = `Call in Progress (${m}:${s})`;
                }, 1000);
            });
        }

        if (declineBtn) {
            declineBtn.addEventListener('click', () => {
                this.endFakeCall();
            });
        }
    }

    startFakeCall(callerName, delaySecs = 0) {
        const modal = document.getElementById('safetyToolkitModal');
        if (modal) modal.classList.add('hidden');

        if (delaySecs > 0) {
            alert(`Fake call scheduled in ${delaySecs} seconds. Put your phone on the table.`);
            setTimeout(() => this.triggerFakeCallUI(callerName), delaySecs * 1000);
        } else {
            this.triggerFakeCallUI(callerName);
        }
    }

    triggerFakeCallUI(callerName) {
        const overlay = document.getElementById('fakeCallOverlay');
        const nameDisplay = document.getElementById('fakeCallerNameDisplay');
        const stateText = document.getElementById('fakeCallStateText');
        const acceptBtn = document.getElementById('fakeCallAcceptBtn');
        const mockPad = document.getElementById('fakeCallMockPad');
        const timerDisplay = document.getElementById('fakeCallTimerDisplay');

        if (nameDisplay) nameDisplay.textContent = callerName || "Police Command Unit";
        if (stateText) stateText.textContent = "Incoming Audio Call...";
        if (acceptBtn) acceptBtn.classList.remove('hidden');
        if (mockPad) mockPad.classList.add('hidden');
        if (timerDisplay) timerDisplay.classList.add('hidden');

        if (overlay) overlay.classList.remove('hidden');
        this.startRingtone();
    }

    startRingtone() {
        this.stopRingtone();
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            this.fakeCallAudioCtx = new AudioCtx();

            const playDualTone = () => {
                if (!this.fakeCallAudioCtx || this.fakeCallAudioCtx.state === 'closed') return;
                const osc1 = this.fakeCallAudioCtx.createOscillator();
                const osc2 = this.fakeCallAudioCtx.createOscillator();
                const gain = this.fakeCallAudioCtx.createGain();

                osc1.frequency.value = 440;
                osc2.frequency.value = 480;
                gain.gain.value = 0.25;

                osc1.connect(gain);
                osc2.connect(gain);
                gain.connect(this.fakeCallAudioCtx.destination);

                osc1.start();
                osc2.start();
                setTimeout(() => {
                    try {
                        osc1.stop();
                        osc2.stop();
                        osc1.disconnect();
                        osc2.disconnect();
                    } catch {}
                }, 1800);
            };

            playDualTone();
            this.fakeCallRingtoneInterval = setInterval(playDualTone, 4000);
        } catch {}
    }

    stopRingtone() {
        if (this.fakeCallRingtoneInterval) {
            clearInterval(this.fakeCallRingtoneInterval);
            this.fakeCallRingtoneInterval = null;
        }
        if (this.fakeCallAudioCtx) {
            try { this.fakeCallAudioCtx.close(); } catch {}
            this.fakeCallAudioCtx = null;
        }
    }

    endFakeCall() {
        this.stopRingtone();
        if (this.fakeCallActiveTimer) {
            clearInterval(this.fakeCallActiveTimer);
            this.fakeCallActiveTimer = null;
        }
        const overlay = document.getElementById('fakeCallOverlay');
        if (overlay) overlay.classList.add('hidden');
    }

    renderFakeCallTab(container) {
        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2">
                    <div class="flex items-center gap-2">
                        <span class="text-xl">📞</span>
                        <div>
                            <h3 class="text-sm font-bold text-[var(--text-primary)]">Discreet Fake Incoming Call</h3>
                            <p class="text-xs text-[var(--text-secondary)]">Simulate an urgent incoming telephone call to safely escape an uncomfortable or threatening situation.</p>
                        </div>
                    </div>
                </div>

                <div class="space-y-3">
                    <div>
                        <label class="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Caller Name / Title:</label>
                        <input type="text" id="fakeCallerInput" value="Police Dispatch HQ" placeholder="e.g. Mom, Officer Sharma, Chief Inspector" class="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-[var(--border-primary)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-emerald-500 font-semibold min-h-[44px]">
                    </div>

                    <label class="block text-xs font-semibold text-[var(--text-secondary)]">Trigger Delay:</label>
                    <div class="grid grid-cols-4 gap-2">
                        <button type="button" data-fake-delay="0" class="py-2.5 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                            Now
                        </button>
                        <button type="button" data-fake-delay="10" class="py-2.5 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                            10s
                        </button>
                        <button type="button" data-fake-delay="30" class="py-2.5 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                            30s
                        </button>
                        <button type="button" data-fake-delay="60" class="py-2.5 px-2 rounded-xl bg-[var(--bg-card-subtle)] hover:bg-emerald-600/20 border border-[var(--border-primary)] hover:border-emerald-500 text-xs font-bold text-[var(--text-primary)] transition min-h-[44px]">
                            1 Min
                        </button>
                    </div>
                </div>
            </div>
        `;

        container.querySelectorAll('[data-fake-delay]').forEach(btn => {
            btn.addEventListener('click', () => {
                const delay = parseInt(btn.getAttribute('data-fake-delay'), 10);
                const caller = container.querySelector('#fakeCallerInput').value.trim() || 'Police Dispatch HQ';
                this.startFakeCall(caller, delay);
            });
        });
    }

    // =========================================================================
    // FEATURE E: EVIDENCE RECORDER (Local MediaRecorder Audio with Consent Note)
    // =========================================================================

    async startAudioRecording() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            alert('Audio recording is not supported on this browser.');
            return;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            this.mediaRecorder = new MediaRecorder(stream);
            this.audioChunks = [];

            this.mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) this.audioChunks.push(e.data);
            };

            this.mediaRecorder.onstop = () => {
                this.recordedAudioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
                this.recordedAudioUrl = URL.createObjectURL(this.recordedAudioBlob);
                stream.getTracks().forEach(t => t.stop());
                this.renderTab('recorder');
            };

            this.mediaRecorder.start();
            this.isRecordingAudio = true;
            this.recordStartTime = Date.now();

            this.renderTab('recorder');

            this.recordTimerInterval = setInterval(() => {
                const timerEl = document.getElementById('recordTimerDuration');
                if (timerEl && this.recordStartTime) {
                    const elapsedSecs = Math.floor((Date.now() - this.recordStartTime) / 1000);
                    const m = String(Math.floor(elapsedSecs / 60)).padStart(2, '0');
                    const s = String(elapsedSecs % 60).padStart(2, '0');
                    timerEl.textContent = `REC: ${m}:${s}`;
                }
            }, 1000);
        } catch (err) {
            alert('Microphone permission was denied or is unavailable: ' + err.message);
        }
    }

    stopAudioRecording() {
        if (this.mediaRecorder && this.isRecordingAudio) {
            this.mediaRecorder.stop();
            this.isRecordingAudio = false;
            if (this.recordTimerInterval) {
                clearInterval(this.recordTimerInterval);
                this.recordTimerInterval = null;
            }
        }
    }

    renderRecorderTab(container) {
        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2">
                    <div class="flex items-center gap-2">
                        <span class="text-xl">🎙️</span>
                        <div>
                            <h3 class="text-sm font-bold text-[var(--text-primary)]">Discreet Audio Evidence Recorder</h3>
                            <p class="text-xs text-[var(--text-secondary)]">Records ambient audio locally on your device. Audio is never sent to external servers.</p>
                        </div>
                    </div>
                </div>

                <div class="p-5 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] text-center space-y-4">
                    ${this.isRecordingAudio ? `
                        <div class="flex items-center justify-center gap-2 text-red-500 font-mono text-xs font-bold uppercase animate-pulse">
                            <span class="w-3 h-3 rounded-full bg-red-500"></span>
                            <span id="recordTimerDuration">REC: 00:00</span>
                        </div>
                        <button type="button" id="stopRecordBtn" class="w-full py-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm shadow transition active:scale-95 cursor-pointer min-h-[44px]">
                            ⏹️ Stop & Save Recording
                        </button>
                    ` : `
                        <button type="button" id="startRecordBtn" class="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow transition active:scale-95 cursor-pointer min-h-[44px]">
                            🔴 Start Audio Recording
                        </button>
                    `}

                    ${this.recordedAudioUrl ? `
                        <div class="pt-4 border-t border-[var(--border-primary)] space-y-3 text-left">
                            <span class="text-xs font-bold text-white block">Saved Evidence Recording:</span>
                            <audio controls src="${this.recordedAudioUrl}" class="w-full rounded-xl"></audio>
                            <a href="${this.recordedAudioUrl}" download="ResQ360_Evidence_${Date.now()}.webm" class="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow transition active:scale-95 min-h-[44px]">
                                ⬇️ Download Audio File (.webm)
                            </a>
                        </div>
                    ` : ''}
                </div>

                <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
                    <span class="font-bold">⚠️ Legal Consent Notice:</span> Check local audio recording consent laws in your jurisdiction before recording conversations. Recordings remain strictly within your device's browser memory.
                </div>
            </div>
        `;

        const startBtn = container.querySelector('#startRecordBtn');
        const stopBtn = container.querySelector('#stopRecordBtn');

        if (startBtn) startBtn.addEventListener('click', () => this.startAudioRecording());
        if (stopBtn) stopBtn.addEventListener('click', () => this.stopAudioRecording());
    }

    // =========================================================================
    // FEATURE F: ONE-TAP "SHARE LIVE LOCATION" (navigator.share + Clipboard)
    // =========================================================================

    async shareLiveLocation() {
        const pos = (typeof this.getPositionCallback === 'function') 
            ? this.getPositionCallback() 
            : null;

        if (!pos) {
            alert('Live GPS location is currently resolving. Please wait a moment.');
            return;
        }

        const mapsLink = `https://maps.google.com/?q=${pos.lat},${pos.lng}`;
        const timeStr = new Date().toLocaleTimeString();
        const text = `🚨 RESQ360 LIVE LOCATION ALERT\n📍 Address: ${pos.address || 'GPS Coordinates'}\n🌍 Google Maps: ${mapsLink}\n🕒 Time: ${timeStr}\nEmergency Assistance Needed!`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: 'My ResQ360 Live Location',
                    text: text,
                    url: mapsLink
                });
                return;
            } catch (err) {
                // If user cancelled, return; if failed, fall back to clipboard
                if (err.name === 'AbortError') return;
            }
        }

        // Fallback to Clipboard Copy
        try {
            await navigator.clipboard.writeText(text);
            alert('✓ Live location & emergency message copied to clipboard! You can paste it into SMS, WhatsApp, or Telegram.');
        } catch {
            prompt('Copy your emergency GPS link below:', mapsLink);
        }
    }

    renderShareTab(container) {
        const pos = (typeof this.getPositionCallback === 'function') 
            ? this.getPositionCallback() 
            : null;

        const coords = pos ? `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}` : 'Resolving GPS...';
        const address = pos?.address || 'Locating address...';

        container.innerHTML = `
            <div class="space-y-4">
                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2">
                    <div class="flex items-center gap-2">
                        <span class="text-xl">📍</span>
                        <div>
                            <h3 class="text-sm font-bold text-[var(--text-primary)]">One-Tap Live Location Broadcast</h3>
                            <p class="text-xs text-[var(--text-secondary)]">Broadcast your precise street coordinates directly via any messaging or social app.</p>
                        </div>
                    </div>
                </div>

                <div class="p-4 rounded-2xl bg-[var(--bg-card-subtle)] border border-[var(--border-primary)] space-y-2 text-xs">
                    <div class="font-mono text-emerald-400 font-bold">CURRENT COORDINATES: ${escapeHtml(coords)}</div>
                    <div class="text-[var(--text-secondary)] truncate">ADDRESS: ${escapeHtml(address)}</div>
                </div>

                <button type="button" id="shareLocationNowBtn" class="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer min-h-[44px]">
                    <i data-lucide="share-2" class="w-4 h-4"></i>
                    <span>Share Location via Native Apps / Copy</span>
                </button>
            </div>
        `;

        const shareBtn = container.querySelector('#shareLocationNowBtn');
        if (shareBtn) {
            shareBtn.addEventListener('click', () => this.shareLiveLocation());
        }
    }

    // =========================================================================
    // FEATURE G: OFFLINE SOS QUEUE STATUS BADGE & AUTO-SYNC LISTENER
    // =========================================================================

    initOfflineQueueListener() {
        const updateBadge = () => {
            const count = supabaseService.getQueuedCount();
            const badge = document.getElementById('toolkitQueuedBadge');
            if (badge) {
                if (count > 0) {
                    badge.textContent = `Queued: ${count}`;
                    badge.classList.remove('hidden');
                } else {
                    badge.classList.add('hidden');
                }
            }
        };

        window.addEventListener('resq360:queue_changed', updateBadge);
        window.addEventListener('online', () => {
            supabaseService.syncOfflineQueue().then(updateBadge);
        });

        setTimeout(updateBadge, 1500);
    }
}

export const safetyToolkit = new SafetyToolkit();
