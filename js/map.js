
/* ==========================================
   RNS NAVIGATE
   CAMPUS MAP + FACILITY SEARCH
========================================== */

import * as maplibregl from
    "https://unpkg.com/maplibre-gl@6.19.0/dist/maplibre-gl.mjs";

// ==========================================
// 1. CAMPUS FACILITY DATA
// ==========================================

const API_BASE = "http://127.0.0.1:5000/api";

let facilities = [];

async function loadFacilities() {
    const response = await fetch(`${API_BASE}/locations`);

    if (!response.ok) {
        throw new Error("Failed to load campus locations");
    }

    const data = await response.json();

    facilities = data.locations;

    console.log("Loaded locations from Flask:", facilities.length);
}


// ==========================================
// 2. MAP INITIALIZATION
// ==========================================

const mapElement = document.getElementById("campusMap");

const mapStatus = document.getElementById("mapStatus");

const searchInput = document.getElementById("facilitySearch");

const resultsContainer = document.getElementById("facilityResults");

const searchFeedback = document.getElementById("searchFeedback");
// ROUTE PLANNER ELEMENTS

const routeFrom = document.getElementById("routeFrom");

const routeTo = document.getElementById("routeTo");

const findRouteButton = document.getElementById("findRoute");

const swapRouteButton = document.getElementById("swapRoute");

const routeStatus = document.getElementById("routeStatus");


// TURN BY TURN DIRECTIONS ELEMENTS

const directionsPanel =
    document.getElementById("directionsPanel");

const directionsFromTo =
    document.getElementById("directionsFromTo");

const directionsDistance =
    document.getElementById("directionsDistance");

const directionsDuration =
    document.getElementById("directionsDuration");

const directionsStepCount =
    document.getElementById("directionsStepCount");

const directionsList =
    document.getElementById("directionsList");


// Route markers

let routeStartMarker = null;

let routeEndMarker = null;

const markers = {};

let campusMap;
let mapIsReady = false;


/* =====================================
   MULTIPLE ROUTE MANAGEMENT
===================================== */

let availableRoutes = [];
let selectedRouteIndex = 0;

let currentRouteStart = null;
let currentRouteDestination = null;


/* =====================================
   LIVE NAVIGATION STATE
===================================== */

let liveNavigationActive = false;
let gpsWatchId = null;

let userLocationMarker = null;

let currentRouteCoordinates = [];
let currentRouteLeg = null;
let currentRouteManeuvers = [];

let announcedManeuvers = new Set();

// let offRouteCount = 0;
let currentManeuverIndex = -1;


/* =====================================
   AUTOMATIC REROUTING STATE
===================================== */

let rerouteInProgress = false;
let lastRerouteTime = 0;

let offRouteCount = 0;

const OFF_ROUTE_DISTANCE = 40;
const OFF_ROUTE_CONFIRMATIONS = 3;
const REROUTE_COOLDOWN = 15000;


// ==========================================
// 3. STATUS MESSAGES
// ==========================================

function showStatus(message) {

    if (mapStatus) {
        mapStatus.textContent = message;
        mapStatus.style.display = "flex";
    }

}

function hideStatus() {

    if (mapStatus) {
        mapStatus.style.display = "none";
    }

}


// ==========================================
// 4. CREATE MAP
// ==========================================

function initializeMap() {

    if (!mapElement) {
        showStatus("Map container not found.");
        return;
    }

    campusMap = new maplibregl.Map({

        container: "campusMap",

        style: "https://tiles.openfreemap.org/styles/dark",

        center: [77.5184739, 12.9012543],

        zoom: 17,

        minZoom: 14,

        maxZoom: 20

    });

    // TEMPORARY: Capture CSE entrance coordinates

    campusMap.on("click", function (e) {

        console.log(
            "CSE Entrance Coordinates:",
            e.lngLat.lng,
            e.lngLat.lat
        );

    });

    campusMap.addControl(
        new maplibregl.NavigationControl(),
        "top-right"
    );

    campusMap.addControl(
        new maplibregl.ScaleControl({
            unit: "metric"
        }),
        "bottom-left"
    );

    campusMap.on("load", function () {

        mapIsReady = true;

        hideStatus();

        addAllMarkers();

        populateRouteOptions();

        findRouteButton.disabled = false;

        console.log("RNSIT map loaded successfully.");

    });

    campusMap.on("error", function (event) {

        console.error(
            "[RNSIT MAP ERROR]",
            event.error || event
        );

        // Only show the blocking error when
        // the map has not initialized yet.

        if (!mapIsReady) {

            showStatus(
                "Unable to initialize the map. Check the browser console."
            );

        }

    });

    window.addEventListener("resize", () => {
        campusMap.resize();
    });

}


// ==========================================
// 5. ADD FACILITY MARKERS
// ==========================================

function addAllMarkers() {

    const locationGroups = new Map();

    // Group facilities by their exact coordinates
    facilities.forEach(facility => {

        if (!facility.coordinates) return;

        const key = facility.coordinates.join(",");

        if (!locationGroups.has(key)) {
            locationGroups.set(key, []);
        }

        locationGroups.get(key).push(facility);

    });

    // Create one marker for each unique location
    locationGroups.forEach(group => {

        const popupContent = document.createElement("div");
        popupContent.className = "campus-popup";

        const heading = document.createElement("h3");

        heading.textContent =
            group.length > 1
                ? "Departments at this location"
                : group[0].name;

        popupContent.appendChild(heading);

        group.forEach(facility => {

            const item = document.createElement("div");
            item.className = "campus-popup-item";

            const name = document.createElement("strong");
            name.textContent = facility.name;

            const category = document.createElement("p");
            category.textContent = facility.category;

            const description = document.createElement("p");
            description.textContent = facility.description;

            item.appendChild(name);
            item.appendChild(category);
            item.appendChild(description);

            popupContent.appendChild(item);

        });

        const popup = new maplibregl.Popup({
            offset: 25
        }).setDOMContent(popupContent);

        const marker = new maplibregl.Marker({
            color: "#91AFC5"
        })
            .setLngLat(group[0].coordinates)
            .setPopup(popup)
            .addTo(campusMap);

        // Allow search to find the marker for each facility
        group.forEach(facility => {
            markers[facility.id] = marker;
        });

    });

    console.log(
        "Total facilities:",
        facilities.length
    );

    console.log(
        "Unique marker locations:",
        locationGroups.size
    );

}



// ==========================================
// 6. FACILITY SEARCH
// ==========================================


async function displaySearchResults(query) {

    resultsContainer.innerHTML = "";
    searchFeedback.textContent = "";

    if (!query.trim()) {
        resultsContainer.hidden = true;
        return;
    }

    try {
        const response = await fetch(
            `${API_BASE}/search?q=${encodeURIComponent(query)}`
        );

        const data = await response.json();

        resultsContainer.hidden = false;

        if (!data.results || data.results.length === 0) {
            resultsContainer.innerHTML =
                "<p class='no-results'>No facilities found.</p>";
            return;
        }

        data.results.forEach(facility => {

            const result = document.createElement("button");
            result.type = "button";
            result.className = "facility-result";

            const name = document.createElement("strong");
            name.textContent = facility.name;

            const category = document.createElement("span");
            category.textContent = facility.category;

            result.append(name, category);

            result.addEventListener("click", () => {
                selectFacility(facility);
            });

            resultsContainer.appendChild(result);
        });

    } catch (error) {
        console.error("Search error:", error);
        searchFeedback.textContent = "Unable to search locations.";
    }
}



// ==========================================
// 7. SELECT A FACILITY
// ==========================================

function selectFacility(facility) {

    if (!facility.coordinates) {

        searchFeedback.textContent =
            "Exact map location is not verified yet. We need to add its coordinates.";

        return;

    }

    searchFeedback.textContent =
        facility.name + " selected.";

    campusMap.flyTo({

        center: facility.coordinates,

        zoom: 19,

        speed: 1.2,

        essential: true

    });

    const marker = markers[facility.id];

    if (marker) {
        marker.togglePopup();
    }

    resultsContainer.hidden = true;

}


// ==========================================
// 8. SEARCH INPUT EVENT
// ==========================================

if (searchInput) {

    searchInput.addEventListener("input", function () {

        displaySearchResults(this.value);

    });

}


// ==========================================
// 9. START APPLICATION
// ==========================================

// ==========================================
// 10. POPULATE ROUTE DROPDOWNS
// ==========================================

function populateRouteOptions() {

    const availableFacilities = facilities.filter(
        facility =>
            Array.isArray(facility.coordinates) &&
            facility.coordinates.length === 2
    );

    routeFrom.innerHTML =
        '<option value="">Choose starting point</option>';

    routeTo.innerHTML =
        '<option value="">Choose destination</option>';

    availableFacilities.forEach(facility => {

        const option1 = new Option(
            facility.name,
            facility.id
        );

        const option2 = new Option(
            facility.name,
            facility.id
        );

        routeFrom.add(option1);
        routeTo.add(option2);

    });

    // Default example

    routeFrom.value = "main-entrance";
    routeTo.value = "cse";

}


// ==========================================
// 11. DISTANCE CALCULATION
// ==========================================

function calculateDistance(pointA, pointB) {

    const toRadians = value => value * Math.PI / 180;

    const [lon1, lat1] = pointA;
    const [lon2, lat2] = pointB;

    const earthRadius = 6371000;

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return 2 * earthRadius *
        Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

}


// ==========================================
// 12. FIND ROUTE PREVIEW
// ==========================================


/* ==========================================
   REAL WALKING ROUTE USING VALHALLA
========================================== */

/* ==========================================
   DECODE VALHALLA POLYLINE6
========================================== */

function decodePolyline6(encoded) {

    let index = 0;
    let latitude = 0;
    let longitude = 0;

    const coordinates = [];

    function decodeValue() {

        let result = 0;
        let shift = 0;
        let byte;

        do {

            if (index >= encoded.length) {
                throw new Error("Invalid route polyline.");
            }

            byte = encoded.charCodeAt(index++) - 63;

            result |= (byte & 0x1f) << shift;

            shift += 5;

        } while (byte >= 0x20);

        return (result & 1)
            ? ~(result >> 1)
            : (result >> 1);

    }

    while (index < encoded.length) {

        latitude += decodeValue();
        longitude += decodeValue();

        // GeoJSON uses longitude first
        coordinates.push([
            longitude / 1000000,
            latitude / 1000000
        ]);

    }

    return coordinates;

}


/* ==========================================
   ACTUAL WALKING ROUTE
========================================== */

/* ==========================================
   STAGE 5 - ROUTE INSTRUCTIONS
========================================== */

// Convert route distance into readable format

function formatRouteDistance(km) {

    if (!Number.isFinite(km)) {
        return "--";
    }

    if (km < 1) {
        return Math.round(km * 1000) + " metres";
    }

    return km.toFixed(2) + " km";

}


// Convert seconds into minutes and hours

function formatRouteDuration(seconds) {

    if (!Number.isFinite(seconds) || seconds < 0) {
        return "--";
    }

    const totalMinutes = Math.round(seconds / 60);

    if (totalMinutes < 60) {
        return Math.max(1, totalMinutes) + " min";
    }

    const hours = Math.floor(totalMinutes / 60);

    const remainingMinutes = totalMinutes % 60;

    return remainingMinutes
        ? hours + " hr " + remainingMinutes + " min"
        : hours + " hr";

}


// Display individual navigation instructions


function renderRouteDirections(
    leg,
    trip,
    start,
    destination,
    routeCoordinates
) {

    // Show the directions panel
    directionsPanel.hidden = false;

    // Create directions container if it doesn't exist
    let container = document.getElementById("turn-by-turn");

    if (!container) {
        container = document.createElement("div");
        container.id = "turn-by-turn";
        directionsPanel.appendChild(container);
    }

    container.replaceChildren();

    // Get Valhalla maneuvers
    const maneuvers = leg.maneuvers || [];

    if (maneuvers.length === 0) {
        container.textContent =
            "No turn-by-turn instructions available.";
        return;
    }

    // =====================================
    // HEADER
    // =====================================

    const header = document.createElement("div");
    header.className = "directions-header";

    const heading = document.createElement("h3");
    heading.textContent = "Walking directions";

    const routeNames = document.createElement("p");
    routeNames.textContent =
        `${start.name} → ${destination.name}`;

    header.append(heading, routeNames);

    container.appendChild(header);

    // =====================================
    // SPEAK DIRECTIONS BUTTON
    // =====================================

    const speakButton = document.createElement("button");
    speakButton.className = "speak-directions";
    speakButton.type = "button";
    speakButton.textContent = "🔊 Listen to directions";

    speakButton.addEventListener("click", () => {

        if (!("speechSynthesis" in window)) {
            alert("Speech is not supported in this browser.");
            return;
        }

        window.speechSynthesis.cancel();

        const spokenInstructions = maneuvers
            .map(maneuver =>
                maneuver.verbal_pre_transition_instruction ||
                maneuver.instruction
            )
            .filter(Boolean)
            .join(". ");

        const speech = new SpeechSynthesisUtterance(
            spokenInstructions
        );

        speech.lang = "en-IN";
        speech.rate = 0.9;

        window.speechSynthesis.speak(speech);
    });

    container.appendChild(speakButton);



    /* =====================================
       GPS NAVIGATION CONTROLS
    ===================================== */

    const liveControls = document.createElement("div");

    liveControls.className = "live-navigation-controls";

    // Button to request GPS permission
    const enableGPSButton = document.createElement("button");

    enableGPSButton.type = "button";
    enableGPSButton.className = "start-live-navigation";
    enableGPSButton.textContent = "📍 Enable GPS";

    // Button to start guided navigation
    const startGPSButton = document.createElement("button");

    startGPSButton.type = "button";
    startGPSButton.className = "start-live-navigation";
    startGPSButton.textContent = "▶ Start GPS Navigation";
    startGPSButton.style.display = "none";

    // Stop navigation button
    const stopGPSButton = document.createElement("button");

    stopGPSButton.type = "button";
    stopGPSButton.className = "stop-live-navigation";
    stopGPSButton.textContent = "■ Stop Navigation";
    stopGPSButton.style.display = "none";

    // Status message
    const liveStatus = document.createElement("p");

    liveStatus.id = "live-navigation-status";
    liveStatus.className = "live-navigation-status";
    liveStatus.textContent =
        "GPS navigation is optional. You can use directions without it.";


    // Request GPS permission
    enableGPSButton.addEventListener("click", function () {

        if (!navigator.geolocation) {

            liveStatus.textContent =
                "Your browser does not support GPS location.";

            return;
        }

        liveStatus.textContent =
            "Requesting your location...";

        navigator.geolocation.getCurrentPosition(

            function (position) {

                liveStatus.textContent =
                    "GPS enabled. You can now start guided navigation.";

                enableGPSButton.style.display = "none";

                startGPSButton.style.display = "inline-block";

            },

            function (error) {

                if (error.code === 1) {

                    liveStatus.textContent =
                        "Location permission denied. " +
                        "You can still use the normal directions.";

                } else {

                    liveStatus.textContent =
                        "Unable to get GPS location. " +
                        "Please try again.";

                }

            },

            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 0
            }

        );

    });


    // Start guided navigation
    startGPSButton.addEventListener("click", async function () {

        await startLiveNavigation();

        if (liveNavigationActive) {

            startGPSButton.style.display = "none";
            enableGPSButton.style.display = "none";

            stopGPSButton.style.display = "inline-block";

        }

    });


    // Stop guided navigation
    stopGPSButton.addEventListener("click", function () {

        stopLiveNavigation();

        stopGPSButton.style.display = "none";

        enableGPSButton.style.display = "inline-block";

        startGPSButton.style.display = "none";

    });


    // Add controls to directions container
    liveControls.append(
        enableGPSButton,
        startGPSButton,
        stopGPSButton
    );

    container.append(
        liveControls,
        liveStatus
    );



    // =====================================
    // DISTANCE FORMATTER
    // Valhalla units are kilometers
    // =====================================

    function formatManeuverDistance(kilometers) {

        if (
            typeof kilometers !== "number" ||
            !Number.isFinite(kilometers)
        ) {
            return "";
        }

        const meters = kilometers * 1000;

        if (meters < 1000) {
            return `${Math.round(meters)} m`;
        }

        return `${kilometers.toFixed(1)} km`;
    }

    // =====================================
    // TIME FORMATTER
    // =====================================

    function formatManeuverTime(seconds) {

        if (
            typeof seconds !== "number" ||
            !Number.isFinite(seconds)
        ) {
            return "";
        }

        const minutes = Math.round(seconds / 60);

        if (minutes < 1) {
            return "Less than 1 min";
        }

        return `${minutes} min`;
    }

    // =====================================
    // MANEUVER ICONS
    // =====================================

    function getManeuverIcon(type) {

        const icons = {
            1: "↑",
            2: "↗",
            3: "↖",

            4: "◎",
            5: "↗",
            6: "↖",

            7: "↑",
            8: "↑",

            9: "↗",
            10: "↱",
            11: "⤴",

            12: "↶",
            13: "↷",

            14: "⤴",
            15: "↰",
            16: "↖",

            17: "↑",
            18: "↱",
            19: "↰",

            20: "↱",
            21: "↰",

            22: "↑",
            23: "↗",
            24: "↖",

            25: "⇢",

            26: "⟳",
            27: "⟳",

            28: "⛴",
            29: "⛴",

            30: "🚍",
            31: "↔",
            32: "↑",
            33: "🚍",
            34: "↔",
            35: "◎",
            36: "◎"
        };

        return icons[type] || "↑";
    }

    // =====================================
    // DIRECTIONS LIST
    // =====================================

    const list = document.createElement("ol");
    list.className = "directions-list";

    maneuvers.forEach((maneuver, index) => {

        const item = document.createElement("li");
        item.className = "directions-step";

        // Icon
        const icon = document.createElement("div");
        icon.className = "maneuver-icon";
        icon.textContent = getManeuverIcon(
            Number(maneuver.type)
        );

        // Instruction
        const content = document.createElement("div");
        content.className = "maneuver-content";

        const instruction = document.createElement("p");
        instruction.className = "maneuver-instruction";

        instruction.textContent =
            maneuver.instruction ||
            maneuver.verbal_transition_alert_instruction ||
            "Continue along the route";

        // Distance and duration
        const details = document.createElement("p");
        details.className = "maneuver-details";

        const distance = formatManeuverDistance(
            maneuver.length
        );

        const duration = formatManeuverTime(
            maneuver.time
        );

        details.textContent = [distance, duration]
            .filter(Boolean)
            .join(" · ");

        content.append(instruction, details);

        // Click step to focus map
        const stepButton = document.createElement("button");
        stepButton.className = "directions-step-button";
        stepButton.type = "button";
        stepButton.setAttribute(
            "aria-label",
            `Show step ${index + 1} on map`
        );

        stepButton.append(icon, content);

        stepButton.addEventListener("click", () => {

            const shapeIndex = Number(
                maneuver.begin_shape_index
            );

            const point = routeCoordinates[shapeIndex];

            if (point && campusMap) {

                campusMap.easeTo({
                    center: point,
                    zoom: 18,
                    duration: 700
                });
            }
        });

        item.appendChild(stepButton);
        list.appendChild(item);
    });

    container.appendChild(list);
}


/* ==========================================
   DRAW SELECTED ROUTE ON MAP
========================================== */

function drawSelectedRoute(route) {

    if (!route || !route.trip) {
        throw new Error("Selected route is unavailable.");
    }

    const trip = route.trip;

    if (!trip.legs || !trip.legs.length) {
        throw new Error("Route has no walking directions.");
    }

    const leg = trip.legs[0];

    if (!leg.shape) {
        throw new Error("Route geometry is missing.");
    }

    const coordinates = decodePolyline6(leg.shape);

    if (coordinates.length < 2) {
        throw new Error("Invalid route coordinates.");
    }

    // Save selected route information
    currentRouteCoordinates = coordinates;
    currentRouteLeg = leg;
    currentRouteManeuvers = leg.maneuvers || [];

    announcedManeuvers.clear();
    currentManeuverIndex = -1;
    offRouteCount = 0;

    // Remove previous route layers
    if (campusMap.getLayer("campus-route-line")) {
        campusMap.removeLayer("campus-route-line");
    }

    if (campusMap.getLayer("campus-route-casing")) {
        campusMap.removeLayer("campus-route-casing");
    }

    if (campusMap.getSource("campus-route")) {
        campusMap.removeSource("campus-route");
    }

    // Add selected route GeoJSON
    campusMap.addSource("campus-route", {
        type: "geojson",
        data: {
            type: "Feature",
            properties: {
                routeId: route.id
            },
            geometry: {
                type: "LineString",
                coordinates: coordinates
            }
        }
    });

    // Route border
    campusMap.addLayer({
        id: "campus-route-casing",
        type: "line",
        source: "campus-route",
        layout: {
            "line-cap": "round",
            "line-join": "round"
        },
        paint: {
            "line-color": "#FFFFFF",
            "line-width": 10,
            "line-opacity": 0.85
        }
    });

    // Main route
    campusMap.addLayer({
        id: "campus-route-line",
        type: "line",
        source: "campus-route",
        layout: {
            "line-cap": "round",
            "line-join": "round"
        },
        paint: {
            "line-color": "#49B5F5",
            "line-width": 6,
            "line-opacity": 1
        }
    });

    // Update start marker
    if (routeStartMarker) {
        routeStartMarker.remove();
    }

    routeStartMarker = new maplibregl.Marker({
        color: "#39B68A"
    })
        .setLngLat(currentRouteStart.coordinates)
        .addTo(campusMap);

    // Update destination marker
    if (routeEndMarker) {
        routeEndMarker.remove();
    }

    routeEndMarker = new maplibregl.Marker({
        color: "#E45C68"
    })
        .setLngLat(currentRouteDestination.coordinates)
        .addTo(campusMap);

    // Fit map around selected route
    const bounds = new maplibregl.LngLatBounds();

    coordinates.forEach(point => bounds.extend(point));

    campusMap.fitBounds(bounds, {
        padding: 90,
        maxZoom: 19,
        duration: 900
    });

    // Update directions for selected route
    renderRouteDirections(
        leg,
        trip,
        currentRouteStart,
        currentRouteDestination,
        coordinates
    );

    // Update summary
    const summary = trip.summary || leg.summary || {};


    const distanceElement = document.getElementById(
        "directionsDistance"
    );

    const durationElement = document.getElementById(
        "directionsDuration"
    );

    const stepCountElement = document.getElementById(
        "directionsStepCount"
    );

    if (distanceElement) {
        distanceElement.textContent =
            formatRouteDistance(summary.length);
    }

    if (durationElement) {
        durationElement.textContent =
            formatRouteDuration(summary.time);
    }

    if (stepCountElement) {
        stepCountElement.textContent =
            currentRouteManeuvers.length;
    }

    const fromToElement = document.getElementById(
        "directionsFromTo"
    );

    if (fromToElement) {
        fromToElement.textContent =
            `${currentRouteStart.name} → ${currentRouteDestination.name}`;
    }


    const distanceText = formatRouteDistance(
        summary.length
    );

    const durationText = formatRouteDuration(
        summary.time
    );

    routeStatus.textContent =
        `${route.label}: ${distanceText} | ETA: ${durationText}`;

    console.log("Selected route:", route.id);
    console.log("Route distance:", summary.length);
    console.log("Route duration:", summary.time);
}


/* ==========================================
   RENDER ROUTE ALTERNATIVES
========================================== */

function renderRouteOptions() {

    let panel = document.getElementById(
        "route-options"
    );

    if (!panel) {

        panel = document.createElement("div");

        panel.id = "route-options";

        panel.className = "route-options";

        directionsPanel.insertBefore(
            panel,
            directionsPanel.firstChild
        );
    }

    panel.replaceChildren();

    const heading = document.createElement("h3");

    heading.textContent = "Choose your walking route";

    panel.appendChild(heading);

    const description = document.createElement("p");

    description.textContent =
        "Compare available routes by distance and estimated time.";

    panel.appendChild(description);

    availableRoutes.forEach((route, index) => {

        const button = document.createElement("button");

        button.type = "button";

        button.className = "route-option-card";

        button.setAttribute(
            "aria-pressed",
            String(index === selectedRouteIndex)
        );

        if (index === selectedRouteIndex) {
            button.classList.add("selected-route");
        }

        const summary =
            route.trip.summary ||
            route.trip.legs[0].summary ||
            {};

        const distance = document.createElement("strong");

        distance.textContent = formatRouteDistance(
            summary.length ?? route.distance_km
        );

        const duration = document.createElement("span");

        duration.textContent =
            "ETA: " +
            formatRouteDuration(
                summary.time ?? route.duration_seconds
            );

        const label = document.createElement("span");

        label.textContent = route.label;

        const content = document.createElement("div");

        content.className = "route-option-details";

        content.append(label, distance, duration);

        button.appendChild(content);

        button.addEventListener("click", () => {

            if (selectedRouteIndex === index) {
                return;
            }

            selectedRouteIndex = index;

            renderRouteOptions();

            drawSelectedRoute(route);

        });

        panel.appendChild(button);

    });

}

/* ==========================================
   FIND ROUTE - MULTIPLE ROUTE SUPPORT
========================================== */

async function showCampusRoute() {

    const start = facilities.find(
        facility => facility.id === routeFrom.value
    );

    const destination = facilities.find(
        facility => facility.id === routeTo.value
    );

    // Validate locations
    if (!start || !destination) {

        routeStatus.textContent =
            "Please select both locations.";

        return;
    }

    if (start.id === destination.id) {

        routeStatus.textContent =
            "Starting point and destination must differ.";

        return;
    }

    if (
        start.coordinates[0] === destination.coordinates[0] &&
        start.coordinates[1] === destination.coordinates[1]
    ) {

        routeStatus.textContent =
            "Both locations have the same coordinates.";

        return;
    }

    findRouteButton.disabled = true;

    directionsPanel.hidden = true;

    routeStatus.textContent =
        "Finding available walking routes...";

    try {

        const response = await fetch(
            `${API_BASE}/routes`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    from_id: start.id,
                    to_id: destination.id
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {

            throw new Error(
                data.error || "Route calculation failed."
            );
        }

        // Backend returns an array of route objects
        if (
            !Array.isArray(data.routes) ||
            data.routes.length === 0
        ) {

            throw new Error(
                "No walking routes were found."
            );
        }

        // Validate route geometry
        availableRoutes = data.routes.filter(route => {

            return (
                route.trip &&
                route.trip.legs &&
                route.trip.legs.length > 0 &&
                route.trip.legs[0].shape
            );

        });

        if (availableRoutes.length === 0) {

            throw new Error(
                "No valid route geometry was returned."
            );
        }

        // Save route endpoints
        currentRouteStart = start;

        currentRouteDestination = destination;

        // Reset route selection
        selectedRouteIndex = 0;

        // Display route choices
        directionsPanel.hidden = false;

        renderRouteOptions();

        // Draw recommended route initially
        drawSelectedRoute(
            availableRoutes[selectedRouteIndex]
        );

        console.log(
            "Available routes:",
            availableRoutes.length
        );

        console.log(
            "Route alternatives:",
            availableRoutes
        );

    } catch (error) {

        console.error("Route error:", error);

        routeStatus.textContent =
            "Unable to calculate route: " +
            error.message;

        directionsPanel.hidden = true;

    } finally {

        findRouteButton.disabled = false;

    }

}



// ==========================================
// 13. ROUTE BUTTON EVENTS
// ==========================================

findRouteButton.addEventListener(
    "click",
    showCampusRoute
);


// Swap locations

swapRouteButton.addEventListener("click", () => {

    const oldStart = routeFrom.value;

    routeFrom.value = routeTo.value;

    routeTo.value = oldStart;

});


async function startApplication() {

    try {
        showStatus("Loading campus locations...");

        await loadFacilities();

        initializeMap();

    } catch (error) {

        console.error(error);

        showStatus("Unable to connect to campus backend.");
    }
}

startApplication();


/* =====================================
   DISTANCE BETWEEN TWO GPS COORDINATES
===================================== */

function getDistanceMeters(point1, point2) {

    const toRadians = value => value * Math.PI / 180;

    const earthRadius = 6371000;

    const lon1 = toRadians(point1[0]);
    const lat1 = toRadians(point1[1]);

    const lon2 = toRadians(point2[0]);
    const lat2 = toRadians(point2[1]);

    const deltaLat = lat2 - lat1;
    const deltaLon = lon2 - lon1;

    const a =
        Math.sin(deltaLat / 2) ** 2 +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(deltaLon / 2) ** 2;

    const c = 2 * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );

    return earthRadius * c;
}


/* =====================================
   FIND NEAREST ROUTE POINT
===================================== */

function findNearestRoutePoint(userCoordinates) {

    let nearestIndex = 0;
    let nearestDistance = Infinity;

    currentRouteCoordinates.forEach((point, index) => {

        const distance = getDistanceMeters(
            userCoordinates,
            point
        );

        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestIndex = index;
        }
    });

    return {
        index: nearestIndex,
        distance: nearestDistance
    };
}


/* =====================================
   SPEAK A NAVIGATION INSTRUCTION
===================================== */

function speakNavigationInstruction(message) {

    if (!("speechSynthesis" in window)) {
        return;
    }

    const speech = new SpeechSynthesisUtterance(message);

    speech.lang = "en-IN";
    speech.rate = 0.95;

    window.speechSynthesis.speak(speech);
}


/* =====================================
   CREATE LIVE LOCATION MARKER
===================================== */

function createUserLocationMarker() {

    const element = document.createElement("div");

    element.className = "live-location-marker";

    userLocationMarker = new maplibregl.Marker({
        element: element,
        anchor: "center"
    })
        .setLngLat(currentRouteCoordinates[0])
        .addTo(campusMap);
}


/* =====================================
   UPDATE GPS LOCATION
===================================== */


function handleLivePosition(position) {

    if (!liveNavigationActive) {
        return;
    }

    const longitude = position.coords.longitude;
    const latitude = position.coords.latitude;

    const userCoordinates = [
        longitude,
        latitude
    ];

    const accuracy = position.coords.accuracy;

    // Ignore very inaccurate GPS readings
    if (accuracy > 35) {
        return;
    }

    // Update current location marker
    if (userLocationMarker) {

        userLocationMarker.setLngLat(
            userCoordinates
        );

    } else {

        createUserLocationMarker();

    }

    // Find nearest point on current route
    const nearest = findNearestRoutePoint(
        userCoordinates
    );

    // =================================
    // OFF-ROUTE DETECTION
    // =================================

    if (nearest.distance > OFF_ROUTE_DISTANCE) {

        offRouteCount++;

        const navStatus = document.getElementById(
            "live-navigation-status"
        );

        if (offRouteCount >= OFF_ROUTE_CONFIRMATIONS) {

            if (navStatus) {
                navStatus.textContent =
                    "You are off route. Recalculating...";
            }

            recalculateGPSRoute(position);

            return;

        }

    } else {

        offRouteCount = 0;

    }

    // =================================
    // NEXT MANEUVER
    // =================================

    const nextManeuver =
        currentRouteManeuvers.find(
            maneuver =>
                Number(maneuver.begin_shape_index) >=
                nearest.index
        );

    if (nextManeuver) {

        const maneuverIndex =
            currentRouteManeuvers.indexOf(nextManeuver);

        currentManeuverIndex = maneuverIndex;

        // Highlight current instruction
        document.querySelectorAll(
            ".directions-step"
        ).forEach((step, index) => {

            step.classList.toggle(
                "active-maneuver",
                index === maneuverIndex
            );

        });

        const maneuverPoint =
            currentRouteCoordinates[
            Number(nextManeuver.begin_shape_index)
            ];

        if (maneuverPoint) {

            const distanceToManeuver =
                getDistanceMeters(
                    userCoordinates,
                    maneuverPoint
                );

            // Announce once when approaching a turn
            if (
                distanceToManeuver <= 30 &&
                !announcedManeuvers.has(maneuverIndex)
            ) {

                const instruction =
                    nextManeuver.verbal_transition_alert_instruction ||
                    nextManeuver.verbal_pre_transition_instruction ||
                    nextManeuver.instruction;

                if (instruction) {
                    speakNavigationInstruction(instruction);
                }

                announcedManeuvers.add(maneuverIndex);

            }

        }

    }

    // =================================
    // ARRIVAL DETECTION
    // =================================

    const destination =
        currentRouteCoordinates[
        currentRouteCoordinates.length - 1
        ];

    if (!destination) {
        return;
    }

    const distanceToDestination =
        getDistanceMeters(
            userCoordinates,
            destination
        );

    if (distanceToDestination <= 15) {

        stopLiveNavigation();

        const navStatus = document.getElementById(
            "live-navigation-status"
        );

        if (navStatus) {
            navStatus.textContent =
                "You have arrived at your destination.";
        }

        speakNavigationInstruction(
            "You have arrived at your destination."
        );

    }

}



/* =====================================
   GPS ERROR HANDLER
===================================== */


function handleLivePositionError(error) {

    console.error("GPS error:", error);

    liveNavigationActive = false;

    if (gpsWatchId !== null) {

        navigator.geolocation.clearWatch(
            gpsWatchId
        );

        gpsWatchId = null;

    }

    const navStatus = document.getElementById(
        "live-navigation-status"
    );

    if (!navStatus) {
        return;
    }

    if (error.code === 1) {

        navStatus.textContent =
            "Location permission denied. " +
            "Normal directions are still available.";

    } else if (error.code === 2) {

        navStatus.textContent =
            "Your location is unavailable. " +
            "You can continue using normal directions.";

    } else {

        navStatus.textContent =
            "GPS timed out. Please try again.";

    }

}



/* =====================================
   START LIVE NAVIGATION
===================================== */


async function startLiveNavigation() {

    if (liveNavigationActive) {
        return;
    }

    if (!navigator.geolocation) {
        alert("Geolocation is not supported by this browser.");
        return;
    }

    const destinationId = routeTo.value;

    if (!destinationId) {
        alert("Please select a destination first.");
        return;
    }

    const destination = facilities.find(
        facility => facility.id === destinationId
    );

    if (!destination) {
        alert("Destination not found.");
        return;
    }

    const navStatus = document.getElementById(
        "live-navigation-status"
    );

    if (navStatus) {
        navStatus.textContent =
            "Getting your GPS location...";
    }

    navigator.geolocation.getCurrentPosition(

        async function (position) {

            try {

                const latitude = position.coords.latitude;
                const longitude = position.coords.longitude;

                if (navStatus) {
                    navStatus.textContent =
                        "Calculating GPS-based walking route...";
                }

                // Request a new route from the actual GPS location
                const response = await fetch(
                    "http://127.0.0.1:5000/api/routes/gps",
                    {
                        method: "POST",

                        headers: {
                            "Content-Type": "application/json"
                        },

                        body: JSON.stringify({
                            latitude: latitude,
                            longitude: longitude,
                            to_id: destinationId
                        })
                    }
                );

                const trip = await response.json();

                if (!response.ok) {
                    throw new Error(
                        trip.error || "GPS route calculation failed."
                    );
                }

                if (
                    trip.trip.status !== 0 ||
                    !trip.trip.legs ||
                    !trip.trip.legs.length
                ) {
                    throw new Error(
                        "No walking route found from your location."
                    );
                }

                const leg = trip.trip.legs[0];

                // Decode Valhalla's GPS-origin route
                const routeCoordinates = decodePolyline6(
                    leg.shape
                );

                if (!routeCoordinates.length) {
                    throw new Error(
                        "Unable to decode GPS route."
                    );
                }

                // Save the new route
                currentRouteCoordinates = routeCoordinates;

                currentRouteLeg = leg;

                currentRouteManeuvers = leg.maneuvers || [];

                announcedManeuvers.clear();

                offRouteCount = 0;

                // Update the route on the MapLibre map
                const routeSource = campusMap.getSource(
                    "campus-route"
                );

                if (routeSource) {

                    routeSource.setData({
                        type: "Feature",

                        properties: {},

                        geometry: {
                            type: "LineString",
                            coordinates: routeCoordinates
                        }
                    });

                }

                // Create a temporary starting location
                const gpsStart = {
                    id: "gps-start",
                    name: "Your current location",
                    coordinates: [
                        longitude,
                        latitude
                    ]
                };

                // Update the directions panel
                renderRouteDirections(
                    leg,
                    trip.trip,
                    gpsStart,
                    destination,
                    routeCoordinates
                );

                // GPS route is ready; now begin live navigation
                liveNavigationActive = true;

                if (navStatus) {
                    navStatus.textContent =
                        "GPS navigation started.";
                }

                // Update GPS controls
                const enableGPSButton = document.querySelector(
                    ".start-live-navigation"
                );

                const startGPSButton = document.querySelector(
                    ".start-live-navigation"
                );

                const stopGPSButton = document.querySelector(
                    ".stop-live-navigation"
                );

                if (stopGPSButton) {
                    stopGPSButton.style.display =
                        "inline-block";
                }

                // Begin continuous GPS tracking
                gpsWatchId = navigator.geolocation.watchPosition(
                    handleLivePosition,
                    handleLivePositionError,
                    {
                        enableHighAccuracy: true,
                        maximumAge: 2000,
                        timeout: 15000
                    }
                );

                // Process the initial GPS position immediately
                handleLivePosition(position);

            } catch (error) {

                console.error(
                    "GPS navigation error:",
                    error
                );

                liveNavigationActive = false;

                if (navStatus) {
                    navStatus.textContent =
                        error.message;
                }

                alert(error.message);

            }

        },

        function (error) {

            handleLivePositionError(error);

        },

        {
            enableHighAccuracy: true,
            maximumAge: 2000,
            timeout: 15000
        }

    );

}



/* =====================================
   STOP LIVE NAVIGATION
===================================== */

function stopLiveNavigation() {

    liveNavigationActive = false;

    if (gpsWatchId !== null) {

        navigator.geolocation.clearWatch(
            gpsWatchId
        );

        gpsWatchId = null;

    }

    if (userLocationMarker) {

        userLocationMarker.remove();

        userLocationMarker = null;

    }

    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }

    const navStatus = document.getElementById(
        "live-navigation-status"
    );

    if (navStatus) {
        navStatus.textContent =
            "Live navigation stopped.";
    }

}


/* =====================================
   AUTOMATIC GPS REROUTING
===================================== */

async function recalculateGPSRoute(position) {

    if (!liveNavigationActive || rerouteInProgress) {
        return;
    }

    // Prevent repeated API requests
    const now = Date.now();

    if (now - lastRerouteTime < REROUTE_COOLDOWN) {
        return;
    }

    const destinationId = routeTo.value;

    if (!destinationId) {
        console.error("Destination not selected.");
        return;
    }

    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;

    const navStatus = document.getElementById(
        "live-navigation-status"
    );

    rerouteInProgress = true;
    lastRerouteTime = now;

    if (navStatus) {
        navStatus.textContent = "Recalculating route...";
    }

    try {

        const response = await fetch(
            "/api/routes/gps",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    latitude: latitude,
                    longitude: longitude,
                    to_id: destinationId
                })
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Route recalculation failed."
            );
        }

        if (
            !result.trip ||
            result.trip.status !== 0 ||
            !result.trip.legs ||
            !result.trip.legs.length
        ) {
            throw new Error("No alternative route found.");
        }

        const newTrip = result.trip;
        const newLeg = newTrip.legs[0];

        const newCoordinates = decodePolyline6(
            newLeg.shape
        );

        if (!newCoordinates || newCoordinates.length < 2) {
            throw new Error("Invalid route geometry.");
        }

        // Save the new route
        currentRouteCoordinates = newCoordinates;
        currentRouteLeg = newLeg;
        currentRouteManeuvers = newLeg.maneuvers || [];

        // Reset tracking for the new route
        announcedManeuvers.clear();
        offRouteCount = 0;
        currentManeuverIndex = -1;

        // Update map route
        const routeSource = campusMap.getSource(
            "campus-route"
        );

        if (routeSource) {

            routeSource.setData({
                type: "Feature",

                properties: {},

                geometry: {
                    type: "LineString",
                    coordinates: newCoordinates
                }
            });

        }

        // Refresh directions
        const destination = facilities.find(
            facility => facility.id === destinationId
        );

        if (destination) {

            const gpsStart = {
                id: "gps-start",
                name: "Your current location",
                coordinates: [
                    longitude,
                    latitude
                ]
            };

            renderRouteDirections(
                newLeg,
                newTrip,
                gpsStart,
                destination,
                newCoordinates
            );

            // Keep GPS navigation controls in active state
            const gpsButtons = document.querySelectorAll(
                ".live-navigation-controls button"
            );

            gpsButtons.forEach(button => {

                if (button.textContent.includes("Enable GPS")) {
                    button.style.display = "none";
                }

                if (button.textContent.includes("Start GPS Navigation")) {
                    button.style.display = "none";
                }

                if (button.textContent.includes("Stop Navigation")) {
                    button.style.display = "inline-block";
                }

            });

        }

        // Update live GPS marker
        if (userLocationMarker) {
            userLocationMarker.setLngLat([
                longitude,
                latitude
            ]);
        }

        if (navStatus) {
            navStatus.textContent =
                "New route calculated. Continue walking.";
        }

        speakNavigationInstruction(
            "Route updated. Continue along the new directions."
        );

    } catch (error) {

        console.error("Rerouting error:", error);

        if (navStatus) {
            navStatus.textContent =
                "Unable to recalculate route. " +
                "Please follow the existing directions.";
        }

    } finally {

        rerouteInProgress = false;

    }

}
