# 🚨 ResQ360 - Instant Emergency Response & Nearby Services Hub

ResQ360 is a full-featured, responsive emergency response application connected to **Supabase**. It provides real-time GPS geolocation, live OpenStreetMap discovery of nearby **Police Stations, Fire Brigade, and Hospitals ONLY**, three distinct high-urgency **SOS Buttons** with automatic calling of the nearest facility, distress siren audio, and automated emergency location dispatch to Home Contacts via WhatsApp and SMS.

---

## 🌟 Key Features

1. **Supabase Backend Integration**:
   - Supabase Auth: User Sign-Up, Sign-In, Sign-Out, and Session management.
   - User Profile & Medical ID (Blood Group, Allergies, Emergency Notes).
   - Home Emergency Contacts synced with Supabase Database (CRUD operations with Row Level Security).
   - Real-time SOS incident logging into Supabase `sos_logs` table.
   - In-app Supabase configuration modal + instant offline Demo/Guest mode.

2. **Live Current Location & Reverse Geocoding**:
   - HTML5 Geolocation with real-time GPS tracking (`watchPosition`), accuracy in meters, and pulsating radar marker.
   - OpenStreetMap Nominatim reverse geocoding to human-readable street address.

3. **Nearby Emergency Services Discovery (Police, Fire, Hospitals ONLY)**:
   - Live query to OpenStreetMap Overpass API for:
     - 👮 **Police Stations** (`amenity=police`)
     - 🚒 **Fire Brigade / Stations** (`amenity=fire_station`)
     - 🏥 **Hospitals & Clinics** (`amenity=hospital`, `amenity=clinic`)
   - Interactive Leaflet dark-theme tactical map with custom glowing SVG badges.
   - Interactive popups with distance (in km/meters), address, direct "Call Facility" (`tel:`) and "Route / Navigate" (Google Maps navigation) buttons.
   - Filter by Category (All, Police Only, Fire Only, Hospital Only) and configurable search radius (1km, 3km, 5km, 10km, 20km).

4. **3 Distinct Emergency SOS Buttons**:
   - 🚨 **POLICE SOS Button**: Auto-locates the closest police station, initiates direct phone call (`tel:100` or local station), and generates WhatsApp/SMS emergency broadcasts with GPS coordinates to saved Home Contacts.
   - 🚒 **FIRE BRIGADE SOS Button**: Auto-locates closest fire department, prompts emergency call (`tel:101`), and broadcasts fire distress alert.
   - 🏥 **HOSPITAL / MEDICAL SOS Button**: Auto-locates closest hospital/ambulance (`tel:102/108`), shares vital medical ID (blood group, allergies), and alerts family.
   - Safety Features:
     - 3-second safety abort countdown to prevent accidental triggers.
     - Synthesized high-urgency Web Audio API emergency siren alarm.
     - Screen strobe distress lighting.
     - Real-time incident logging into Supabase.

5. **Home Emergency Contacts**:
   - Add/Edit/Delete emergency family & guardian contacts.
   - One-tap WhatsApp SOS message containing live Google Maps link `https://maps.google.com/?q=lat,lng` and timestamp.
   - One-tap direct phone call button per contact.

---

## 🚀 Quick Start Guide (How to Run on Any Laptop)

### 1. Extract / Unzip the Folder
Extract the zip file on your laptop.

### 2. Launching the App:

- **💻 Windows Laptop**:
  - Simply **double-click `start.bat`**. It will start the server and automatically launch your default browser at `http://localhost:8080`.
  - *Or open Command Prompt / PowerShell in the folder and run:*
    ```cmd
    python server.py 8080
    ```

- **🍏 Mac / MacBook**:
  - Simply **double-click `start.command`**.
  - *Or open Terminal in the folder and run:*
    ```bash
    python3 server.py 8080
    ```
    Then open [http://localhost:8080](http://localhost:8080) in your browser.

- **🐧 Linux Laptop**:
  - Open terminal and run:
    ```bash
    bash start.sh
    ```

### 3. Open on Mobile Phone (Same Wi-Fi):
1. Connect your phone to the same Wi-Fi network as the laptop.
2. In the ResQ360 web app, click the **"Mobile App"** button in the top navigation bar to see your laptop's local network URL and scan the QR code.


---

## 🗄️ Supabase Backend Setup

To connect your own Supabase project:

1. Create a free project at [supabase.com](https://supabase.com).
2. Go to **SQL Editor** in your Supabase dashboard and run the included `schema.sql` script.
3. In the ResQ360 web application, click the **Database Status** button (or "Demo Mode" pill in the header) and enter:
   - **Supabase Project URL** (e.g. `https://xyzcompany.supabase.co`)
   - **Supabase Anon Public Key** (from Settings > API)
4. Click **Save & Connect Supabase**. The application will instantly switch from Demo Mode to Live Supabase Backend!

---

## 📂 File Architecture

```
ResQ360/
├── index.html            # Main responsive web interface (HTML5, Tailwind CSS, Leaflet, Lucide)
├── app.js                # Main application orchestrator & UI event handlers
├── emergencyEngine.js    # GPS Geolocation, Overpass API queries, Web Audio Siren & SOS engine
├── mapService.js         # Leaflet map manager, tactical markers, popups & route highlighter
├── supabaseClient.js     # Supabase SDK integration (Auth, Profile, Contacts CRUD, SOS logs)
├── config.js             # Emergency constants, hotlines (112, 100, 101, 102), and settings
├── styles.css            # Tactical dark emergency theme, button animations & strobe effects
├── schema.sql            # Supabase database schema with RLS policies and trigger functions
├── server.py             # Python 3 development HTTP server
└── README.md             # Documentation
```
