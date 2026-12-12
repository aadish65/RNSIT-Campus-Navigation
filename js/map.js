
/* ==========================================
   RNS NAVIGATE
   CAMPUS MAP + FACILITY SEARCH
========================================== */

import * as maplibregl from
    "https://unpkg.com/maplibre-gl@6.19.0/dist/maplibre-gl.mjs";

// ==========================================
// 1. CAMPUS FACILITY DATA
// ==========================================
/* ==========================================
   CAMPUS BUILDING FOOTPRINTS
========================================== */

let selectedBuildingPopup = null;

const API_BASE = "http://127.0.0.1:5000/api";

let facilities = [];
let lastGPSCoordinates = null;
let lastGPSHeading = 0;
let activeCampusPopup = null;
let activeCampusMarker = null;

function setCampusMarkerSelected(marker, selected) {

    if (!marker) return;

    const color = selected ? "#FF2020" : "#91AFC5";

    // Use MapLibre's own marker colour API
    if (typeof marker.setColor === "function") {
        marker.setColor(color);
    }

    // Fallback styling
    const element = marker.getElement();

    if (element) {
        element.classList.toggle(
            "campus-marker-selected",
            selected
        );

        const svg = element.querySelector("svg");

        if (svg) {
            svg.style.color = color;

            svg.querySelectorAll("path").forEach(path => {
                path.style.fill = color;
                path.setAttribute("fill", color);
            });
        }
    }
}

function closeActiveCampusPopup() {

    const previousPopup = activeCampusPopup;
    const previousMarker = activeCampusMarker;

    // Clear references before removing popup
    activeCampusPopup = null;
    activeCampusMarker = null;

    if (previousPopup) {
        previousPopup.remove();
    }

    if (previousMarker) {
        setCampusMarkerSelected(previousMarker, false);
    }

    // Close any obsolete building popup
    if (selectedBuildingPopup) {
        const oldPopup = selectedBuildingPopup;
        selectedBuildingPopup = null;
        oldPopup.remove();
    }
}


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

const OFF_ROUTE_DISTANCE = 60;
const OFF_ROUTE_CONFIRMATIONS = 4;
const REROUTE_COOLDOWN = 30000;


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


/* ==========================================
   SATELLITE MAP CONTROL
========================================== */

class SatelliteToggleControl {

    onAdd(map) {
        this.map = map;

        this.container = document.createElement("div");
        this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";

        this.button = document.createElement("button");
        this.button.type = "button";
        this.button.className = "satellite-toggle-button";
        this.button.textContent = "Satellite";
        this.button.title = "Switch to satellite view";
        this.button.setAttribute("aria-label", "Switch to satellite view");

        this.button.addEventListener("click", () => {

            if (!this.map.getLayer("satellite-imagery")) {
                return;
            }

            const visibility = this.map.getLayoutProperty(
                "satellite-imagery",
                "visibility"
            );

            const satelliteEnabled = visibility !== "visible";

            this.map.setLayoutProperty(
                "satellite-imagery",
                "visibility",
                satelliteEnabled ? "visible" : "none"
            );

            this.button.textContent =
                satelliteEnabled ? "Dark Map" : "Satellite";

            this.button.title =
                satelliteEnabled
                    ? "Switch to dark map"
                    : "Switch to satellite view";

            this.button.setAttribute(
                "aria-label",
                this.button.title
            );

        });

        this.container.appendChild(this.button);

        return this.container;
    }

    onRemove() {
        this.container.remove();
        this.map = undefined;
    }
}


/* ==========================================
   ADD SATELLITE IMAGERY LAYER
========================================== */




function addSatelliteLayer() {

    // Create satellite source only once
    if (!campusMap.getSource("satellite-imagery-source")) {

        campusMap.addSource("satellite-imagery-source", {

            type: "raster",

            tiles: [
                "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            ],

            tileSize: 256,
            maxzoom: 19,

            attribution:
                "Imagery Sources: Esri, Maxar, Earthstar Geographics, and the GIS User Community"
        });
    }

    // Create satellite layer only once
    if (!campusMap.getLayer("satellite-imagery")) {

        campusMap.addLayer({

            id: "satellite-imagery",

            type: "raster",

            source: "satellite-imagery-source",

            layout: {
                visibility: "visible"
            },

            paint: {
                "raster-opacity": 1
            }
        });

    } else {

        // Always start in satellite mode
        campusMap.setLayoutProperty(
            "satellite-imagery",
            "visibility",
            "visible"
        );
    }

    // Keep satellite imagery enabled by default
    const satelliteButton = document.querySelector(
        ".satellite-toggle-button"
    );

    if (satelliteButton) {

        satelliteButton.textContent = "Dark Map";
        satelliteButton.title = "Switch to dark map";

        satelliteButton.setAttribute(
            "aria-label",
            "Switch to dark map"
        );
    }

    // Bring map labels above satellite imagery
    const styleLayers = campusMap.getStyle().layers || [];

    styleLayers
        .filter(layer => layer.type === "symbol")
        .forEach(layer => {

            if (campusMap.getLayer(layer.id)) {
                campusMap.moveLayer(layer.id);
            }

            if (
                layer.layout &&
                layer.layout["text-field"]
            ) {

                campusMap.setPaintProperty(
                    layer.id,
                    "text-color",
                    "#FFFFFF"
                );

                campusMap.setPaintProperty(
                    layer.id,
                    "text-halo-color",
                    "#263238"
                );

                campusMap.setPaintProperty(
                    layer.id,
                    "text-halo-width",
                    1.5
                );
            }
        });

    console.log("Satellite imagery enabled by default.");
}


/* ==========================================
   MATCH CAMPUS BUILDINGS TO FACILITIES
========================================== */

// Check whether a facility coordinate lies inside a polygon
function pointInRing(point, ring) {

    const [x, y] = point;
    let inside = false;

    for (
        let i = 0, j = ring.length - 1;
        i < ring.length;
        j = i++
    ) {

        const xi = ring[i][0];
        const yi = ring[i][1];

        const xj = ring[j][0];
        const yj = ring[j][1];

        const intersects =
            ((yi > y) !== (yj > y)) &&
            (x < (xj - xi) * (y - yi) / (yj - yi) + xi);

        if (intersects) {
            inside = !inside;
        }
    }

    return inside;
}

function pointInBuilding(point, geometry) {

    if (!geometry || geometry.type !== "Polygon") {
        return false;
    }

    const rings = geometry.coordinates;

    if (!rings || !rings.length) {
        return false;
    }

    // Must be inside the outer ring
    if (!pointInRing(point, rings[0])) {
        return false;
    }

    // Must not be inside an inner hole
    for (let i = 1; i < rings.length; i++) {
        if (pointInRing(point, rings[i])) {
            return false;
        }
    }

    return true;
}


function distanceToBuildingMeters(point, geometry) {

    if (!geometry || geometry.type !== "Polygon") {
        return Infinity;
    }

    // Already inside the building footprint
    if (pointInBuilding(point, geometry)) {
        return 0;
    }

    const [longitude, latitude] = point;

    const metersPerDegreeX =
        111320 * Math.cos(latitude * Math.PI / 180);

    const metersPerDegreeY = 110540;

    let minimumDistance = Infinity;

    // Check distance to every edge of the outer ring
    const ring = geometry.coordinates[0];

    for (let i = 0; i < ring.length - 1; i++) {

        const ax = (ring[i][0] - longitude) * metersPerDegreeX;
        const ay = (ring[i][1] - latitude) * metersPerDegreeY;

        const bx = (ring[i + 1][0] - longitude) * metersPerDegreeX;
        const by = (ring[i + 1][1] - latitude) * metersPerDegreeY;

        const dx = bx - ax;
        const dy = by - ay;

        const lengthSquared = dx * dx + dy * dy;

        let t = 0;

        if (lengthSquared > 0) {
            t = Math.max(
                0,
                Math.min(1, -(ax * dx + ay * dy) / lengthSquared)
            );
        }

        const closestX = ax + t * dx;
        const closestY = ay + t * dy;

        const distance = Math.sqrt(
            closestX * closestX + closestY * closestY
        );

        minimumDistance = Math.min(
            minimumDistance,
            distance
        );
    }

    return minimumDistance;
}


function shrinkBuildingFeature(feature, scale = 0.55) {

    const geometry = feature.geometry;

    if (!geometry ||
        !["Polygon", "MultiPolygon"].includes(geometry.type)) {
        return feature;
    }

    const coordinates = geometry.coordinates;

    const allPoints = geometry.type === "Polygon"
        ? coordinates.flat()
        : coordinates.flat(2);

    const longitudes = allPoints.map(point => point[0]);
    const latitudes = allPoints.map(point => point[1]);

    const centerLng =
        (Math.min(...longitudes) + Math.max(...longitudes)) / 2;

    const centerLat =
        (Math.min(...latitudes) + Math.max(...latitudes)) / 2;

    function scaleRing(ring) {
        return ring.map(([lng, lat]) => [
            centerLng + (lng - centerLng) * scale,
            centerLat + (lat - centerLat) * scale
        ]);
    }

    const smallerCoordinates = geometry.type === "Polygon"
        ? coordinates.map(scaleRing)
        : coordinates.map(polygon =>
            polygon.map(scaleRing)
        );

    return {
        ...feature,
        geometry: {
            ...geometry,
            coordinates: smallerCoordinates
        }
    };
}


/* ==========================================
   LOAD ONLY MATCHED CAMPUS BUILDINGS
========================================== */

function addCampusBuildings() {

    if (!campusMap) return;

    // Remove the old polygon click handler
    if (campusMap._campusBuildingClickHandler) {

        campusMap.off(
            "click",
            "campus-building-fill",
            campusMap._campusBuildingClickHandler
        );

        campusMap._campusBuildingClickHandler = null;
    }

    // Remove building hover handlers' interaction layer
    if (campusMap.getLayer("campus-building-labels")) {
        campusMap.removeLayer("campus-building-labels");
    }

    if (campusMap.getLayer("campus-building-fill")) {
        campusMap.removeLayer("campus-building-fill");
    }

    // Remove old selection layers if present
    [
        "selected-building-fill",
        "selected-building-outline"
    ].forEach(layerId => {

        if (campusMap.getLayer(layerId)) {
            campusMap.removeLayer(layerId);
        }
    });

    // Remove building data sources
    [
        "selected-building",
        "campus-buildings"
    ].forEach(sourceId => {

        if (campusMap.getSource(sourceId)) {
            campusMap.removeSource(sourceId);
        }
    });

    closeActiveCampusPopup();

    console.log("Polygon interaction disabled. Pin navigation only.");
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
        new SatelliteToggleControl(),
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

        addSatelliteLayer();

        addCampusBuildings();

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

    // Group facilities only when their coordinates are identical.
    facilities.forEach(facility => {
        if (
            !Array.isArray(facility.coordinates) ||
            facility.coordinates.length !== 2 ||
            !facility.coordinates.every(Number.isFinite)
        ) {
            return;
        }

        const key = facility.coordinates.join(",");

        if (!locationGroups.has(key)) {
            locationGroups.set(key, []);
        }

        locationGroups.get(key).push(facility);
    });

    locationGroups.forEach(group => {
        const popupContent = document.createElement("div");
        popupContent.className = "campus-popup";

        // Popup header
        const header = document.createElement("div");
        header.className = "campus-popup-header";

        const heading = document.createElement("h3");
        heading.className = "campus-popup-heading";
        heading.textContent = group.length > 1
            ? "Facilities at this location"
            : group[0].name;

        // Explicit close button
        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "campus-popup-close";
        closeButton.textContent = "×";
        closeButton.setAttribute("aria-label", "Close popup");
        closeButton.title = "Close";

        header.append(heading, closeButton);
        popupContent.appendChild(header);

        const list = document.createElement("div");
        list.className = "campus-popup-list";

        group.forEach(facility => {
            const item = document.createElement("section");
            item.className = "campus-popup-item";

            const name = document.createElement("strong");
            name.className = "campus-popup-name";
            name.textContent = facility.name;

            const category = document.createElement("p");
            category.className = "campus-popup-category";
            category.textContent = facility.category || "";

            const description = document.createElement("p");
            description.className = "campus-popup-description";
            description.textContent = facility.description || "";

            const directionsButton = document.createElement("button");
            directionsButton.type = "button";
            directionsButton.className = "campus-directions-button";
            directionsButton.textContent = "📍 Directions";

            directionsButton.addEventListener("click", async () => {
                if (liveNavigationActive) {
                    const switchRoute = window.confirm(
                        `You are currently navigating. Switch to ${facility.name}?`
                    );

                    if (!switchRoute) return;

                    stopLiveNavigation();
                }

                routeTo.value = facility.id;
                closeActiveCampusPopup();

                await startLiveNavigation();
            });

            item.append(
                name,
                category,
                description,
                directionsButton
            );

            list.appendChild(item);
        });

        popupContent.appendChild(list);

        const popup = new maplibregl.Popup({
            closeButton: false,
            closeOnClick: false,
            maxWidth: "none",
            className: "campus-right-popup"
        }).setDOMContent(popupContent);

        // Close button removes popup and resets pin colour.
        closeButton.addEventListener("click", () => {
            popup.remove();
        });

        const marker = new maplibregl.Marker({
            color: "#91AFC5"
        })
            .setLngLat(group[0].coordinates)
            .setPopup(popup)
            .addTo(campusMap);

        group.forEach(facility => {
            markers[facility.id] = marker;
        });

        popup.on("open", () => {
            if (activeCampusPopup && activeCampusPopup !== popup) {
                closeActiveCampusPopup();
            }

            activeCampusPopup = popup;
            activeCampusMarker = marker;

            setCampusMarkerSelected(marker, true);
        });

        popup.on("close", () => {
            if (activeCampusPopup === popup) {
                activeCampusPopup = null;
                activeCampusMarker = null;
            }

            setCampusMarkerSelected(marker, false);
        });
    });

    console.log("Total facilities:", facilities.length);
    console.log("Unique marker locations:", locationGroups.size);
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

    // Outer blue circle — NEVER rotate this element
    element.style.cssText = `
        width: 46px;
        height: 46px;
        border-radius: 50%;
        background: #1976F2;
        border: 3px solid white;
        box-shadow: 0 2px 8px rgba(0,0,0,0.35);
        display: flex;
        align-items: center;
        justify-content: center;
    `;

    // Inner arrow — only this element rotates
    const arrow = document.createElement("div");
    arrow.className = "live-location-arrow";

    arrow.innerHTML = `
        <svg width="25" height="25"
             viewBox="0 0 24 24"
             xmlns="http://www.w3.org/2000/svg">
            <path
                d="M12 2L19 21L12 17L5 21L12 2Z"
                fill="white"
            />
        </svg>
    `;

    arrow.style.cssText = `
        width: 25px;
        height: 25px;
        display: flex;
        align-items: center;
        justify-content: center;
        transform: rotate(0deg);
        transform-origin: center center;
        transition: transform 0.2s ease;
    `;

    element.appendChild(arrow);

    userLocationMarker = new maplibregl.Marker({
        element: element,
        anchor: "center"
    })
        .setLngLat(currentRouteCoordinates[0])
        .addTo(campusMap);
}


function updateLiveArrowHeading(heading) {

    if (!Number.isFinite(heading) || !userLocationMarker) {
        return;
    }

    lastGPSHeading = (heading + 360) % 360;

    const arrow = userLocationMarker
        .getElement()
        .querySelector(".live-location-arrow");

    if (arrow) {
        // Rotate ONLY the inner arrow
        arrow.style.transform =
            `rotate(${lastGPSHeading}deg)`;
    }
}


// Compass heading from device orientation
function handleDeviceOrientation(event) {

    let heading = null;

    // iPhone / Safari compass heading
    if (Number.isFinite(event.webkitCompassHeading)) {
        heading = event.webkitCompassHeading;
    }

    // Android browsers with absolute orientation
    else if (
        event.absolute &&
        Number.isFinite(event.alpha)
    ) {
        heading = (360 - event.alpha) % 360;
    }

    if (heading !== null) {
        updateLiveArrowHeading(heading);
    }
}

// Register compass listeners once
function enableDeviceCompass() {

    if (window.compassListenerEnabled) {
        return;
    }

    window.addEventListener(
        "deviceorientationabsolute",
        handleDeviceOrientation,
        true
    );

    window.addEventListener(
        "deviceorientation",
        handleDeviceOrientation,
        true
    );

    window.compassListenerEnabled = true;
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

    // Always show the current GPS position.
    if (!userLocationMarker) {
        createUserLocationMarker(userCoordinates);
    } else {
        userLocationMarker.setLngLat(userCoordinates);
    }

    // Ignore inaccurate readings only for route calculations.
    if (accuracy > 35) {
        return;
    }

    // Update live location marker
    if (!userLocationMarker) {
        createUserLocationMarker(userCoordinates);
    } else {
        userLocationMarker.setLngLat(userCoordinates);
    }

    // Use GPS heading when available.
    // If unavailable, estimate direction from consecutive GPS positions.
    let heading = position.coords.heading;

    if (
        heading === null ||
        heading === undefined ||
        !Number.isFinite(heading)
    ) {
        if (lastGPSCoordinates) {
            const [lon1, lat1] = lastGPSCoordinates;
            const [lon2, lat2] = userCoordinates;

            const toRad = value => value * Math.PI / 180;
            const toDeg = value => value * 180 / Math.PI;

            const dLon = toRad(lon2 - lon1);

            const y = Math.sin(dLon) * Math.cos(toRad(lat2));
            const x =
                Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
                Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) *
                Math.cos(dLon);

            const movementDistance = getDistanceMeters(
                lastGPSCoordinates,
                userCoordinates
            );

            if (movementDistance > 2) {
                heading = (toDeg(Math.atan2(y, x)) + 360) % 360;
            }
        }
    }

    if (Number.isFinite(heading)) {
        lastGPSHeading = heading;
    }

    const arrow = userLocationMarker
        .getElement()
        .querySelector(".live-location-arrow");

    if (arrow) {
        arrow.style.transform = `rotate(${lastGPSHeading}deg)`;
    }

    lastGPSCoordinates = userCoordinates;


    // Keep the map centred on the user's live GPS position
    campusMap.easeTo({
        center: userCoordinates,
        zoom: Math.max(campusMap.getZoom(), 18),
        duration: 500
    });


    // Find nearest point on current route
    const nearest = findNearestRoutePoint(
        userCoordinates
    );

    // =================================
    // OFF-ROUTE DETECTION
    // =================================

    const allowedDistance = Math.max(
        OFF_ROUTE_DISTANCE,
        accuracy * 2
    );

    if (nearest.distance > allowedDistance) {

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

    const destinationCoordinates =
        currentRouteDestination?.coordinates;

    if (
        Array.isArray(destinationCoordinates) &&
        destinationCoordinates.length === 2
    ) {
        const distanceToDestination = getDistanceMeters(
            userCoordinates,
            destinationCoordinates
        );

        if (distanceToDestination <= 15) {

            // Stop GPS tracking and voice navigation.
            stopLiveNavigation();

            // Update navigation status.
            const navStatus = document.getElementById(
                "live-navigation-status"
            );

            if (navStatus) {
                navStatus.textContent =
                    "You have arrived at your destination.";
            }

            // Replace the actual directions container.
            const directionsContainer =
                document.getElementById("turn-by-turn");

            if (directionsContainer) {
                directionsContainer.innerHTML = `
                    <div class="arrival-complete-message">
                        <div class="arrival-icon">✓</div>
                        <h3>You've reached your destination!</h3>
                        <p>Your campus journey is complete.</p>
                    </div>
                `;
            }

            // Hide the directions disclaimer if present.
            const directionsNote = document.querySelector(
                "#directionsPanel .directions-note"
            );

            if (directionsNote) {
                directionsNote.style.display = "none";
            }

            // Announce arrival.
            speakNavigationInstruction(
                "You have arrived at your destination."
            );

            console.log("Destination reached.");
            return;
        }
    }
}


/* =====================================
   GPS ERROR HANDLER
===================================== */



function handleLivePositionError(error) {
    console.error("GPS error:", error);

    const navStatus = document.getElementById(
        "live-navigation-status"
    );

    if (!navStatus) return;

    if (error.code === 1) {
        // Permission denied: navigation cannot continue.
        liveNavigationActive = false;

        if (gpsWatchId !== null) {
            navigator.geolocation.clearWatch(gpsWatchId);
            gpsWatchId = null;
        }

        navStatus.textContent =
            "Location permission denied. Normal directions are still available.";

    } else if (error.code === 2) {
        // Temporary position unavailable: keep GPS watch active.
        navStatus.textContent =
            "GPS signal temporarily unavailable. Waiting for location updates...";

    } else if (error.code === 3) {
        // Timeout: allow the watch to try again.
        navStatus.textContent =
            "GPS update timed out. Waiting for another location update...";

    } else {
        navStatus.textContent =
            "GPS error. Waiting for another location update.";
    }
}


function updateOriginGapWarning(gap, warning) {

    const existing = document.getElementById(
        "origin-gap-warning"
    );

    if (existing) existing.remove();

    if (!warning || gap == null) return;

    const panel = document.getElementById("directionsPanel");
    const directions = document.getElementById("turn-by-turn");

    if (!panel) return;

    const notice = document.createElement("div");
    notice.id = "origin-gap-warning";

    notice.style.cssText = `
        background: #fff4df;
        border: 1px solid #e8b75c;
        border-left: 4px solid #d99520;
        color: #704b0b;
        padding: 14px 16px;
        margin: 14px 0;
        border-radius: 9px;
        line-height: 1.5;
    `;

    notice.innerHTML = `
        <strong>⚠ Walking path connection warning</strong>
        <p style="margin:6px 0 0">
            Your current location is approximately
            <strong>${Number(gap).toFixed(0)} metres</strong>
            from the mapped walking route.
            Follow an accessible path towards the mapped road
            before continuing.
        </p>
    `;

    if (directions) {
        panel.insertBefore(notice, directions);
    } else {
        panel.appendChild(notice);
    }
}


/* =====================================
   START LIVE NAVIGATION
===================================== */



async function startLiveNavigation() {

    if (liveNavigationActive) return;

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
        navStatus.textContent = "Getting your GPS location...";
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

                const response = await fetch(
                    `${API_BASE}/routes/gps`,
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            latitude,
                            longitude,
                            to_id: destinationId
                        })
                    }
                );

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(
                        data.error || "GPS route calculation failed."
                    );
                }

                // Use the actual route list returned by Flask.
                // Fallback supports responses containing only trip.
                const gpsRoutes = Array.isArray(data.routes)
                    ? data.routes
                    : data.trip
                        ? [{
                            id: "gps-route-1",
                            label: "Recommended",
                            distance_km: data.trip.summary?.length,
                            duration_seconds: data.trip.summary?.time,
                            trip: data.trip
                        }]
                        : [];

                availableRoutes = gpsRoutes.filter(route =>
                    route.trip &&
                    route.trip.status === 0 &&
                    route.trip.legs &&
                    route.trip.legs.length > 0 &&
                    route.trip.legs[0].shape
                );

                if (availableRoutes.length === 0) {
                    throw new Error(
                        "No valid walking route found from your location."
                    );
                }

                // Save the actual GPS starting point.
                const gpsStart = {
                    id: "gps-start",
                    name: "Your current location",
                    coordinates: [longitude, latitude]
                };

                currentRouteStart = gpsStart;
                currentRouteDestination = destination;

                // Reset route selection and navigation state.
                selectedRouteIndex = 0;
                lastGPSCoordinates = null;
                lastGPSHeading = 0;
                announcedManeuvers.clear();
                offRouteCount = 0;
                currentManeuverIndex = -1;

                // IMPORTANT:
                // Refresh the complete route panel and summary.
                directionsPanel.hidden = false;

                renderRouteOptions();

                // This updates:
                // - Map route
                // - Distance
                // - ETA
                // - Route step count
                // - Starting point and destination
                // - Turn-by-turn directions
                // - Route status
                drawSelectedRoute(availableRoutes[0]);
                updateOriginGapWarning(
                    data.origin_gap_m,
                    data.origin_gap_warning
                );

                // Remove the green route-start marker.
                // The blue GPS marker will represent the user.
                if (routeStartMarker) {
                    routeStartMarker.remove();
                    routeStartMarker = null;
                }

                // Start live navigation.
                liveNavigationActive = true;
                enableDeviceCompass();

                if (navStatus) {
                    navStatus.textContent =
                        "GPS navigation started. Follow the updated route.";
                }

                // Update navigation buttons.
                document.querySelectorAll(
                    ".start-live-navigation"
                ).forEach(button => {
                    button.style.display = "none";
                });

                const stopButton = document.querySelector(
                    ".stop-live-navigation"
                );

                if (stopButton) {
                    stopButton.style.display = "inline-block";
                }

                // Begin continuous GPS tracking.
                gpsWatchId = navigator.geolocation.watchPosition(
                    handleLivePosition,
                    handleLivePositionError,
                    {
                        enableHighAccuracy: true,
                        maximumAge: 2000,
                        timeout: 15000
                    }
                );

                // Immediately process the first GPS position.
                handleLivePosition(position);

                console.log("GPS routes loaded:", availableRoutes);
                console.log("GPS starting point:", gpsStart);
                console.log("GPS destination:", destination);

            } catch (error) {

                console.error("GPS navigation error:", error);

                liveNavigationActive = false;

                if (navStatus) {
                    navStatus.textContent = error.message;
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

    // Restore GPS controls after navigation stops
    const startButtons = document.querySelectorAll(
        ".start-live-navigation"
    );

    if (startButtons.length > 0) {
        startButtons[0].style.display = "inline-block";
    }

    if (startButtons.length > 1) {
        startButtons[1].style.display = "none";
    }

    const stopButton = document.querySelector(
        ".stop-live-navigation"
    );

    if (stopButton) {
        stopButton.style.display = "none";
    }

}


/* =====================================
   AUTOMATIC GPS REROUTING
===================================== */


async function recalculateGPSRoute(position) {

    if (!liveNavigationActive || rerouteInProgress) {
        return;
    }

    // Prevent repeated API requests.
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
            `${API_BASE}/routes/gps`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    latitude,
                    longitude,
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

        // Read all routes returned by the backend.
        // Support the single-trip response as a fallback.
        const newRoutes = Array.isArray(result.routes)
            ? result.routes
            : result.trip
                ? [{
                    id: "gps-reroute-1",
                    label: "Recommended",
                    distance_km: result.trip.summary?.length,
                    duration_seconds: result.trip.summary?.time,
                    trip: result.trip
                }]
                : [];

        availableRoutes = newRoutes
            .filter(route =>
                route.trip &&
                route.trip.status === 0 &&
                route.trip.legs &&
                route.trip.legs.length > 0 &&
                route.trip.legs[0].shape
            )
            .map((route, index) => ({
                ...route,
                id: route.id || `gps-reroute-${index + 1}`,
                label: route.label ||
                    (index === 0
                        ? "Recommended"
                        : `Alternative ${index}`)
            }));

        if (availableRoutes.length === 0) {
            throw new Error("No valid alternative route found.");
        }

        const destination = facilities.find(
            facility => facility.id === destinationId
        );

        if (!destination) {
            throw new Error("Destination not found.");
        }

        // Save the new GPS starting point and destination.
        const gpsStart = {
            id: "gps-start",
            name: "Your current location",
            coordinates: [longitude, latitude]
        };

        currentRouteStart = gpsStart;
        currentRouteDestination = destination;

        // Select the recommended route.
        selectedRouteIndex = 0;

        // Reset navigation tracking for the new route.
        announcedManeuvers.clear();
        offRouteCount = 0;
        currentManeuverIndex = -1;

        // Refresh route choices.
        directionsPanel.hidden = false;
        renderRouteOptions();

        // Redraw map, directions, distance, ETA and route steps.
        drawSelectedRoute(availableRoutes[0]);
        updateOriginGapWarning(
            result.origin_gap_m,
            result.origin_gap_warning
        );

        // Keep the live GPS marker at the latest position.
        if (userLocationMarker) {
            userLocationMarker.setLngLat([
                longitude,
                latitude
            ]);
        }

        // Keep navigation buttons in the active state.
        document.querySelectorAll(
            ".start-live-navigation"
        ).forEach(button => {
            button.style.display = "none";
        });

        const stopButton = document.querySelector(
            ".stop-live-navigation"
        );

        if (stopButton) {
            stopButton.style.display = "inline-block";
        }

        if (navStatus) {
            navStatus.textContent =
                "Route updated. Continue walking.";
        }

        console.log("GPS route updated successfully.");
        console.log("New route alternatives:", availableRoutes);

        speakNavigationInstruction(
            "Route updated. Continue along the new directions."
        );

    } catch (error) {

        console.error("Rerouting error:", error);

        if (navStatus) {
            navStatus.textContent =
                "Unable to recalculate route. Please follow the existing directions.";
        }

    } finally {

        rerouteInProgress = false;

    }

}
