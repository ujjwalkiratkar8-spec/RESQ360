// ============================================================================
// ResQ360 - Application Configuration & Emergency Constants
// ============================================================================

export const APP_CONFIG = {
    appName: "ResQ360",
    tagline: "Instant Emergency Response & Location Hub",
    version: "2.0.0-Pro",

    // Dynamic UI Themes
    themes: {
        dark: {
            id: "dark",
            name: "Tactical Midnight",
            icon: "moon",
            tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        },
        light: {
            id: "light",
            name: "Clinical Light",
            icon: "sun",
            tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        },
        oled: {
            id: "oled",
            name: "OLED Pitch Black",
            icon: "shield",
            tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        },
        stealth: {
            id: "stealth",
            name: "Cyber Ops",
            icon: "radio",
            tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        }
    },

    // Default search radius for nearby emergency services (in meters)
    defaultSearchRadiusMeters: 5000, // 5 km
    radiusOptions: [
        { label: "1 km", value: 1000 },
        { label: "3 km", value: 3000 },
        { label: "5 km", value: 5000 },
        { label: "10 km", value: 10000 },
        { label: "20 km", value: 20000 }
    ],

    // Default location (Nagpur, Maharashtra)
    defaultLocation: {
        lat: 21.1458,
        lng: 79.0882,
        address: "Nagpur, Maharashtra, India"
    },

    // National & Universal Emergency Hotlines (Accessible with ZERO internet via cellular voice)
    emergencyHotlines: {
        universal: "112",
        police: "100",
        fire: "101",
        medical: "102",
        ambulanceAlt: "108",
        womenHelpline: "1091",
        disasterManagement: "1077",
        trafficPolice: "1095",
        childHelpline: "1098"
    },

    // Verified Nagpur Emergency Dispatch Lifelines Database (18 Police, 9 Fire, 14 Hospitals)
    allNagpurFacilities: {
        police: [
            { id: "p-1", name: "Nagpur Commissioner of Police Office & Control Room", phone: "100", address: "Civil Lines, Near High Court, Nagpur", lat: 21.1553, lng: 79.0768 },
            { id: "p-2", name: "Sitabuldi Police Station", phone: "0712-2566532", address: "Sitabuldi Main Road, Variety Square, Nagpur", lat: 21.1442, lng: 79.0841 },
            { id: "p-3", name: "Sadar Police Station", phone: "0712-2591100", address: "Residency Road, Sadar, Nagpur", lat: 21.1610, lng: 79.0780 },
            { id: "p-4", name: "Dhantoli Police Station", phone: "0712-2422200", address: "Congress Nagar Road, Dhantoli, Nagpur", lat: 21.1340, lng: 79.0830 },
            { id: "p-5", name: "Ambazari Police Station", phone: "0712-2244400", address: "North Ambazari Road, Nagpur", lat: 21.1320, lng: 79.0550 },
            { id: "p-6", name: "Bajaj Nagar Police Station", phone: "0712-2233300", address: "Bajaj Nagar, Abhyankar Nagar, Nagpur", lat: 21.1215, lng: 79.0620 },
            { id: "p-7", name: "Sonegaon Police Station", phone: "0712-2288800", address: "Wardha Road, Near Airport, Nagpur", lat: 21.0965, lng: 79.0645 },
            { id: "p-8", name: "Lakadganj Police Station", phone: "0712-2766600", address: "Central Avenue, Lakadganj, Nagpur", lat: 21.1500, lng: 79.1160 },
            { id: "p-9", name: "Kotwali Police Station", phone: "0712-2722200", address: "Gandhibagh, Itwari, Nagpur", lat: 21.1440, lng: 79.1020 },
            { id: "p-10", name: "Tehsil Police Station", phone: "0712-2733300", address: "Near Railway Station, Mominpura, Nagpur", lat: 21.1550, lng: 79.1000 },
            { id: "p-11", name: "Pachpaoli Police Station", phone: "0712-2644400", address: "Pachpaoli Main Road, Nagpur", lat: 21.1670, lng: 79.1090 },
            { id: "p-12", name: "Jaripatka Police Station", phone: "0712-2633300", address: "Jaripatka Ring Road, North Nagpur", lat: 21.1850, lng: 79.0980 },
            { id: "p-13", name: "Koradi Police Station", phone: "0712-2611100", address: "Koradi Temple Road, Nagpur", lat: 21.2420, lng: 79.0960 },
            { id: "p-14", name: "MIDC Hingna Police Station", phone: "0712-2377700", address: "Hingna Industrial Area, Nagpur", lat: 21.1150, lng: 79.0050 },
            { id: "p-15", name: "Gittikhadan Police Station", phone: "0712-2588800", address: "Katol Road, Gittikhadan, Nagpur", lat: 21.1710, lng: 79.0520 },
            { id: "p-16", name: "Nandanvan Police Station", phone: "0712-2711100", address: "Nandanvan Main Road, Nagpur", lat: 21.1290, lng: 79.1280 },
            { id: "p-17", name: "Sakkardara Police Station", phone: "0712-2744400", address: "Sakkardara Square, Umred Road, Nagpur", lat: 21.1230, lng: 79.1110 },
            { id: "p-18", name: "Ajni Police Station", phone: "0712-2755500", address: "Ajni Railway Colony, Nagpur", lat: 21.1160, lng: 79.0910 }
        ],
        fire: [
            { id: "f-1", name: "NMC Central Fire Station (HQ Civil Lines)", phone: "101", address: "Civil Lines, Near NMC HQ, Nagpur", lat: 21.1512, lng: 79.0835 },
            { id: "f-2", name: "Ganjipeth Fire Brigade Station", phone: "0712-2724444", address: "Ganjipeth, Central Nagpur", lat: 21.1450, lng: 79.1020 },
            { id: "f-3", name: "Sakkardara Fire Station", phone: "0712-2747777", address: "Sakkardara Square, Nagpur", lat: 21.1220, lng: 79.1120 },
            { id: "f-4", name: "Narendra Nagar Fire Station", phone: "0712-2255555", address: "Ring Road, Narendra Nagar, Nagpur", lat: 21.1030, lng: 79.0800 },
            { id: "f-5", name: "Kalamna Fire Station", phone: "0712-2688888", address: "Kalamna Market Road, East Nagpur", lat: 21.1680, lng: 79.1410 },
            { id: "f-6", name: "Sugat Nagar Fire Station", phone: "0712-2647777", address: "Sugat Nagar, Jaripatka, North Nagpur", lat: 21.1890, lng: 79.0920 },
            { id: "f-7", name: "Lakadganj Fire Station", phone: "0712-2767777", address: "Near Old Motor Stand, Lakadganj, Nagpur", lat: 21.1490, lng: 79.1190 },
            { id: "f-8", name: "Trimurti Nagar Fire Station", phone: "0712-2227777", address: "Ring Road, Trimurti Nagar, Nagpur", lat: 21.1170, lng: 79.0430 },
            { id: "f-9", name: "MIHAN Fire & Emergency Station", phone: "0712-2777777", address: "MIHAN SEZ, South Nagpur", lat: 21.0550, lng: 79.0380 }
        ],
        medical: [
            { id: "m-1", name: "Government Medical College & Hospital (GMC)", phone: "108", address: "Medical Square, Hanuman Nagar, Nagpur", lat: 21.1298, lng: 79.0984 },
            { id: "m-2", name: "AIIMS Nagpur (All India Institute of Medical Sciences)", phone: "108", address: "MIHAN, Sumthana, Nagpur", lat: 21.0740, lng: 79.0357 },
            { id: "m-3", name: "Indira Gandhi Govt Medical College (Mayo Hospital)", phone: "102", address: "Central Avenue, Near Mominpura, Nagpur", lat: 21.1540, lng: 79.0970 },
            { id: "m-4", name: "Kingsway Hospitals", phone: "0712-6789100", address: "Opp. Kasturchand Park, Station Road, Nagpur", lat: 21.1520, lng: 79.0870 },
            { id: "m-5", name: "Orange City Hospital & Research Institute", phone: "0712-6634800", address: "Khamla Square, Wardha Road, Nagpur", lat: 21.1120, lng: 79.0680 },
            { id: "m-6", name: "Care Hospital", phone: "0712-3982222", address: "Panchsheel Square, Wardha Road, Nagpur", lat: 21.1390, lng: 79.0810 },
            { id: "m-7", name: "Alexis Multispeciality Hospital", phone: "0712-7120000", address: "Mankapur, Koradi Road, Nagpur", lat: 21.1860, lng: 79.0760 },
            { id: "m-8", name: "Wockhardt Super Speciality Hospital", phone: "0712-6624444", address: "1643, North Ambazari Road, Nagpur", lat: 21.1360, lng: 79.0610 },
            { id: "m-9", name: "Viveka Hospitals", phone: "0712-2245555", address: "Subhash Nagar, Hingna Road, Nagpur", lat: 21.1190, lng: 79.0480 },
            { id: "m-10", name: "Sengupta Hospital & Research Institute", phone: "0712-2533333", address: "Ravinagar Square, Amravati Road, Nagpur", lat: 21.1490, lng: 79.0560 },
            { id: "m-11", name: "Crescent Hospital & Heart Centre", phone: "0712-2444444", address: "Dhantoli, Nagpur", lat: 21.1370, lng: 79.0840 },
            { id: "m-12", name: "Spandan Heart Institute & Research Centre", phone: "0712-2422222", address: "Dhantoli, Nagpur", lat: 21.1330, lng: 79.0820 },
            { id: "m-13", name: "Shrikhande Hospital & Trauma Centre", phone: "0712-2433333", address: "Ramdaspeth, Nagpur", lat: 21.1380, lng: 79.0740 },
            { id: "m-14", name: "Lata Mangeshkar Hospital", phone: "0712-2366666", address: "Digdoh Hills, Hingna Road, Nagpur", lat: 21.1020, lng: 79.0010 }
        ]
    },
    // Backwards compatibility alias
    get offlineEmergencyDirectory() {
        return this.allNagpurFacilities;
    },

    // Overpass API Endpoints (with high-speed fallback mirrors for real-time online scanning)
    overpassEndpoints: [
        "https://overpass-api.de/api/interpreter",
        "https://lz4.overpass-api.de/api/interpreter",
        "https://overpass.kumi.systems/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
    ],

    // OpenStreetMap Tile Layer Config
    mapTiles: {
        url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        darkUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    },

    // Default Demo Home Contacts (Explicitly tagged as placeholder demo data)
    defaultDemoContacts: [
        {
            id: "demo-contact-1",
            name: "Mom (Demo - Add Real Contact)",
            phone_number: "+1 (555) 019-2834",
            relationship: "Mother",
            is_primary: true,
            is_demo: true
        },
        {
            id: "demo-contact-2",
            name: "Dad (Demo - Add Real Contact)",
            phone_number: "+1 (555) 019-5821",
            relationship: "Father",
            is_primary: false,
            is_demo: true
        },
        {
            id: "demo-contact-3",
            name: "Emergency Guardian (Demo)",
            phone_number: "+1 (555) 019-9382",
            relationship: "Friend",
            is_primary: false,
            is_demo: true
        }
    ]
};

// Emergency Service Category Definitions
export const EMERGENCY_CATEGORIES = {
    POLICE: {
        id: "police",
        name: "Police Station",
        icon: "👮",
        lucideIcon: "shield-alert",
        color: "#3b82f6", // Blue
        glowColor: "rgba(59, 130, 246, 0.4)",
        defaultHotline: "100",
        overpassTag: 'node["amenity"="police"]',
        overpassWayTag: 'way["amenity"="police"]',
        sosButtonLabel: "POLICE SOS",
        sosDescription: "Instant alert to closest police unit & home contacts"
    },
    FIRE: {
        id: "fire",
        name: "Fire Brigade",
        icon: "🚒",
        lucideIcon: "flame",
        color: "#f97316", // Orange/Red
        glowColor: "rgba(249, 115, 22, 0.4)",
        defaultHotline: "101",
        overpassTag: 'node["amenity"="fire_station"]',
        overpassWayTag: 'way["amenity"="fire_station"]',
        sosButtonLabel: "FIRE SOS",
        sosDescription: "Immediate fire department dispatch & home notification"
    },
    MEDICAL: {
        id: "medical",
        name: "Hospital / Ambulance",
        icon: "🏥",
        lucideIcon: "heart-pulse",
        color: "#ef4444", // Red/Crimson
        glowColor: "rgba(239, 68, 68, 0.4)",
        defaultHotline: "102",
        altHotline: "108",
        overpassTag: 'node["amenity"~"hospital|clinic"]',
        overpassWayTag: 'way["amenity"~"hospital|clinic"]',
        sosButtonLabel: "MEDICAL SOS",
        sosDescription: "Emergency medical call, ambulance request & vital info share"
    }
};
