// ============================================================================
// ResQ360 - Theme Service (js/themeService.js)
// Dynamic Theme Presets, Persistence & Map Tile Coordination
// ============================================================================

import { APP_CONFIG } from '../config.js';
import { mapService } from '../mapService.js';

class ThemeService {
    constructor() {
        this.currentTheme = 'dark';
    }

    init() {
        const savedTheme = localStorage.getItem('resq360_theme');
        if (savedTheme && APP_CONFIG.themes[savedTheme]) {
            this.setTheme(savedTheme, false);
        } else {
            const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
            this.setTheme(prefersDark ? 'dark' : 'light', false);
        }

        this.bindThemeDropdown();
    }

    setTheme(themeKey, notifyMap = true) {
        const themeConfig = APP_CONFIG.themes[themeKey] || APP_CONFIG.themes.dark;
        this.currentTheme = themeKey;

        // Apply HTML data-theme attribute
        document.documentElement.setAttribute('data-theme', themeKey);
        localStorage.setItem('resq360_theme', themeKey);

        // Update Theme Button UI Label
        const label = document.getElementById('currentThemeLabel');
        if (label) {
            const shortNames = {
                dark: "Midnight",
                light: "Clinical Light",
                oled: "OLED Black",
                stealth: "Cyber Ops"
            };
            label.textContent = shortNames[themeKey] || themeConfig.name;
        }

        // Swap map tiles dynamically
        if (notifyMap) {
            mapService.setMapTheme(themeKey);
        }

        // Refresh icons if lucide is present
        if (window.lucide) {
            window.lucide.createIcons();
        }
    }

    bindThemeDropdown() {
        const themeBtn = document.getElementById('themeDropdownBtn') || document.getElementById('themeToggleBtn');
        const themeDropdown = document.getElementById('themeMenu') || document.getElementById('themeDropdown');

        if (!themeBtn || !themeDropdown) return;

        themeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            themeDropdown.classList.toggle('hidden');
        });

        document.querySelectorAll('.theme-opt, .theme-option, [data-set-theme], [data-theme-choice]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const selectedTheme = e.currentTarget.getAttribute('data-set-theme') || e.currentTarget.getAttribute('data-theme-choice');
                if (selectedTheme) {
                    this.setTheme(selectedTheme, true);
                    themeDropdown.classList.add('hidden');
                }
            });
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!themeBtn.contains(e.target) && !themeDropdown.contains(e.target)) {
                themeDropdown.classList.add('hidden');
            }
        });
    }
}

export const themeService = new ThemeService();
