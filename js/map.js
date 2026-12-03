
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
   LIVE NAVIGATION STATE
===================================== */

let liveNavigationActive = false;
let gpsWatchId = null;

let userLocationMarker = null;

let currentRouteCoordinates = [];
let currentRouteLeg = null;
let currentRouteManeuvers = [];

let announcedManeuvers = new Set();

let offRouteCount = 0;
let currentManeuverIndex = -1;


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




async function showCampusRoute() {

    const start = facilities.find(
        f => f.id === routeFrom.value
    );

    const destination = facilities.find(
        f => f.id === routeTo.value
    );

    // Validate selections
    if (!start || !destination) {
        routeStatus.textContent =
            "Please select both locations.";
        return;
    }

    if (!start.coordinates || !destination.coordinates) {
        routeStatus.textContent =
            "Location coordinates are missing.";
        return;
    }

    if (start.id === destination.id) {
        routeStatus.textContent =
            "Starting point and destination must be different.";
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
        "Calculating walking directions...";

    try {

        // =================================
        // 1. REQUEST ROUTE FROM FLASK
        // =================================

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

        // =================================
        // 2. EXTRACT VALHALLA RESPONSE
        // =================================

        const trip = data.trip;

        if (!trip || !trip.legs || !trip.legs.length) {
            throw new Error(
                data.status_message ||
                "No walking route found."
            );
        }

        const leg = trip.legs[0];

        if (!leg.shape) {
            throw new Error("Route geometry is missing.");
        }

        // =================================
        // 3. DECODE POLYLINE
        // =================================

        const routeCoordinates =
            decodePolyline6(leg.shape);

        currentRouteCoordinates = routeCoordinates;
        currentRouteLeg = leg;
        currentRouteManeuvers = leg.maneuvers || [];

        announcedManeuvers.clear();

        currentManeuverIndex = -1;
        offRouteCount = 0;

        if (routeCoordinates.length < 2) {
            throw new Error("Invalid route geometry.");
        }

        // =================================
        // 4. CREATE GEOJSON
        // =================================

        const routeGeoJSON = {
            type: "Feature",
            properties: {
                name: "RNSIT Walking Route"
            },
            geometry: {
                type: "LineString",
                coordinates: routeCoordinates
            }
        };

        // =================================
        // 5. REMOVE PREVIOUS ROUTE
        // =================================

        if (campusMap.getLayer("campus-route-line")) {
            campusMap.removeLayer("campus-route-line");
        }

        if (campusMap.getLayer("campus-route-casing")) {
            campusMap.removeLayer("campus-route-casing");
        }

        if (campusMap.getSource("campus-route")) {
            campusMap.removeSource("campus-route");
        }

        // =================================
        // 6. ADD ROUTE SOURCE
        // =================================

        campusMap.addSource("campus-route", {
            type: "geojson",
            data: routeGeoJSON
        });

        // Outer route line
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

        // Main route line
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

        // =================================
        // 7. START MARKER
        // =================================

        if (routeStartMarker) {
            routeStartMarker.remove();
        }

        routeStartMarker = new maplibregl.Marker({
            color: "#39B68A"
        })
            .setLngLat(start.coordinates)
            .addTo(campusMap);

        // =================================
        // 8. DESTINATION MARKER
        // =================================

        if (routeEndMarker) {
            routeEndMarker.remove();
        }

        routeEndMarker = new maplibregl.Marker({
            color: "#91AFC5"
        })
            .setLngLat(destination.coordinates)
            .addTo(campusMap);

        // =================================
        // 9. FIT MAP TO ROUTE
        // =================================

        const bounds = new maplibregl.LngLatBounds();

        routeCoordinates.forEach(point => {
            bounds.extend(point);
        });

        campusMap.fitBounds(bounds, {
            padding: 100,
            maxZoom: 19,
            duration: 1200
        });

        // =================================
        // 10. ROUTE DISTANCE AND DURATION
        // =================================

        const summary = trip.summary || leg.summary || {};

        const distanceKm = summary.length;
        const durationSeconds = summary.time;

        const distanceText = formatRouteDistance(distanceKm);

        const durationText = formatRouteDuration(durationSeconds);

        routeStatus.textContent =
            `Walking route: ${start.name} → ${destination.name} | ` +
            `${distanceText} | Approximately ${durationText}.`;

        // =================================
        // 11. TURN-BY-TURN DIRECTIONS
        // =================================

        renderRouteDirections(
            leg,
            trip,
            start,
            destination
        );

        console.log("Route successfully drawn.");

    } catch (error) {

        console.error("Route error:", error);

        routeStatus.textContent =
            "Unable to display walking route: " +
            error.message;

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

    // Update live location marker
    if (userLocationMarker) {

        userLocationMarker.setLngLat(
            userCoordinates
        );

    } else {

        createUserLocationMarker();

    }

    // Find nearest point on the route
    const nearest = findNearestRoutePoint(
        userCoordinates
    );

    // Find the next maneuver
    const nextManeuver = currentRouteManeuvers.find(
        maneuver =>
            Number(maneuver.begin_shape_index) >=
            nearest.index
    );

    // =====================================
    // OFF-ROUTE DETECTION
    // =====================================

    if (nearest.distance > 40) {

        offRouteCount++;

        if (offRouteCount >= 3) {

            const navStatus = document.getElementById(
                "live-navigation-status"
            );

            if (navStatus) {
                navStatus.textContent =
                    "You appear to be off route. " +
                    "Please return to the highlighted path.";
            }

        }

    } else {

        offRouteCount = 0;

    }

    // =====================================
    // UPDATE CURRENT MANEUVER
    // =====================================

    if (nextManeuver) {

        const maneuverIndex =
            currentRouteManeuvers.indexOf(
                nextManeuver
            );

        currentManeuverIndex = maneuverIndex;

        // Highlight current direction
        document.querySelectorAll(
            ".directions-step"
        ).forEach((step, index) => {

            step.classList.toggle(
                "active-maneuver",
                index === maneuverIndex
            );

        });

        // Get maneuver coordinate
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

            // Announce once when within 30 metres
            if (
                distanceToManeuver <= 30 &&
                !announcedManeuvers.has(maneuverIndex)
            ) {

                const instruction =
                    nextManeuver.verbal_pre_transition_instruction ||
                    nextManeuver.instruction;

                if (instruction) {

                    speakNavigationInstruction(
                        instruction
                    );

                }

                announcedManeuvers.add(
                    maneuverIndex
                );

            }

        }

    }

    // =====================================
    // ARRIVAL DETECTION
    // =====================================

    const destination =
        currentRouteCoordinates[
        currentRouteCoordinates.length - 1
        ];

    const distanceToDestination =
        getDistanceMeters(
            userCoordinates,
            destination
        );

    if (distanceToDestination <= 15) {

        liveNavigationActive = false;

        if (gpsWatchId !== null) {
            navigator.geolocation.clearWatch(gpsWatchId);
            gpsWatchId = null;
        }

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


    if (navStatus) {
        navStatus.textContent =
            "You have arrived at your destination.";
    }

    speakNavigationInstruction(
        "You have arrived at your destination."
    );

    stopLiveNavigation();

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
