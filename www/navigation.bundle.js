(() => {
  // www/navigation.js
  (() => {
    "use strict";
    const VALHALLA_URL = "https://valhalla1.openstreetmap.de/route";
    const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
    const state = {
      destinations: [],
      routeLayer: null,
      destinationMarkers: [],
      activeRoute: null,
      searching: false,
      lastSearchAt: 0,
      navigating: false,
      voiceEnabled: true,
      following: true,
      lastInstruction: -1
    };
    const $ = (id) => document.getElementById(id);
    function getContext() {
      return typeof window.getRidingNavigationContext === "function" ? window.getRidingNavigationContext() : { latitude: null, longitude: null, map: null };
    }
    function setStatus(message) {
      const element = $("navigationSearchStatus");
      if (element) element.textContent = message;
    }
    function formatDuration(seconds) {
      const minutes = Math.round(seconds / 60);
      const hours = Math.floor(minutes / 60);
      const remaining = minutes % 60;
      return hours ? `${hours} hr ${remaining} min` : `${minutes} min`;
    }
    function decodePolyline6(encoded) {
      let index = 0;
      let lat = 0;
      let lon = 0;
      const points = [];
      while (index < encoded.length) {
        let result = 0;
        let shift = 0;
        let byte;
        do {
          byte = encoded.charCodeAt(index++) - 63;
          result |= (byte & 31) << shift;
          shift += 5;
        } while (byte >= 32);
        lat += result & 1 ? ~(result >> 1) : result >> 1;
        result = 0;
        shift = 0;
        do {
          byte = encoded.charCodeAt(index++) - 63;
          result |= (byte & 31) << shift;
          shift += 5;
        } while (byte >= 32);
        lon += result & 1 ? ~(result >> 1) : result >> 1;
        points.push([lat / 1e6, lon / 1e6]);
      }
      return points;
    }
    async function searchPlaces(query) {
      const elapsed = Date.now() - state.lastSearchAt;
      if (elapsed < 1100) {
        await new Promise((resolve) => setTimeout(resolve, 1100 - elapsed));
      }
      state.lastSearchAt = Date.now();
      const url = new URL(NOMINATIM_URL);
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("q", query);
      url.searchParams.set("limit", "6");
      url.searchParams.set("countrycodes", "in");
      const response = await fetch(url.toString(), {
        headers: {
          "Accept": "application/json"
        }
      });
      if (!response.ok) {
        throw new Error(`Place search failed (${response.status})`);
      }
      return response.json();
    }
    function showSearchResults(results) {
      const container = $("navigationSearchResults");
      container.replaceChildren();
      if (!results.length) {
        const message = document.createElement("p");
        message.className = "text-sm text-zinc-400 p-2";
        message.textContent = "No matching places found.";
        container.appendChild(message);
        container.classList.remove("hidden");
        return;
      }
      results.forEach((place) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "block w-full text-left rounded-xl bg-zinc-800 p-3 text-sm text-white";
        const name = document.createElement("span");
        name.className = "block font-bold";
        name.textContent = place.name || place.display_name.split(",")[0];
        const address = document.createElement("span");
        address.className = "block text-xs text-zinc-400 mt-1";
        address.textContent = place.display_name;
        button.append(name, address);
        button.addEventListener("click", () => {
          addDestination({
            lat: Number(place.lat),
            lon: Number(place.lon),
            name: place.name || place.display_name.split(",")[0],
            address: place.display_name
          });
          container.classList.add("hidden");
          $("navigationSearchInput").value = "";
        });
        container.appendChild(button);
      });
      container.classList.remove("hidden");
    }
    async function handleSearch() {
      const input = $("navigationSearchInput");
      const query = input.value.trim();
      if (!query || state.searching) return;
      state.searching = true;
      $("navigationSearchButton").disabled = true;
      setStatus("Searching places...");
      try {
        const results = await searchPlaces(query);
        showSearchResults(results);
        setStatus(`${results.length} places found.`);
      } catch (error) {
        console.error("[Navigation] Place search:", error);
        setStatus(error.message || "Place search failed.");
      } finally {
        state.searching = false;
        $("navigationSearchButton").disabled = false;
      }
    }
    function addDestination(destination) {
      if (!Number.isFinite(destination.lat) || !Number.isFinite(destination.lon)) {
        setStatus("Invalid destination coordinates.");
        return;
      }
      state.destinations.push(destination);
      $("navigationRoutePanel").classList.remove("hidden");
      $("navigationStopCount").textContent = `${state.destinations.length} destination(s)`;
      setStatus(`Added ${destination.name}. Calculating motorcycle route...`);
      calculateRoute();
    }
    function clearRouteLayers() {
      const map = getContext().map;
      if (!map) return;
      if (state.routeLayer) {
        map.removeLayer(state.routeLayer);
        state.routeLayer = null;
      }
      state.destinationMarkers.forEach((marker) => map.removeLayer(marker));
      state.destinationMarkers = [];
    }
    async function calculateRoute() {
      const map = getContext().map;
      if (!map || !Number.isFinite(getContext().latitude) || !Number.isFinite(getContext().longitude)) {
        setStatus("Waiting for a valid GPS location before routing.");
        return;
      }
      if (!state.destinations.length) return;
      setStatus("Calculating motorcycle route...");
      const locations = [
        { lat: getContext().latitude, lon: getContext().longitude },
        ...state.destinations.map((destination) => ({
          lat: destination.lat,
          lon: destination.lon
        }))
      ];
      try {
        const response = await fetch(VALHALLA_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Client-Id": "munnar-ride-companion"
          },
          body: JSON.stringify({
            locations,
            costing: "motorcycle",
            costing_options: {
              motorcycle: {
                use_highways: 0.5,
                use_trails: 0
              }
            },
            units: "kilometers",
            directions_options: {
              units: "kilometers"
            }
          })
        });
        if (!response.ok) {
          throw new Error(`Routing service error (${response.status})`);
        }
        const data = await response.json();
        if (!data.trip || data.trip.status !== 0 || !Array.isArray(data.trip.legs) || !data.trip.legs.length) {
          const errorMessage = data.trip && data.trip.status_message || data.status_message || "No motorcycle route found.";
          console.error("Valhalla motorcycle routing error:", data);
          throw new Error(errorMessage);
        }
        const points = decodePolyline6(data.trip.legs.map((leg) => leg.shape).filter(Boolean)[0] || "");
        if (!points.length) {
          throw new Error("The routing service returned an empty route.");
        }
        clearRouteLayers();
        state.routeLayer = L.polyline(points, {
          color: "#10b981",
          weight: 6,
          opacity: 0.9
        }).addTo(map);
        state.destinations.forEach((destination) => {
          const marker = L.marker([destination.lat, destination.lon]).addTo(map).bindPopup(destination.name);
          state.destinationMarkers.push(marker);
        });
        state.activeRoute = data.trip;
        const distance = data.trip.summary.length;
        const duration = data.trip.summary.time;
        $("navigationRouteDistance").textContent = `${distance.toFixed(1)} km`;
        $("navigationRouteEta").textContent = formatDuration(duration);
        map.fitBounds(state.routeLayer.getBounds(), {
          padding: [35, 35]
        });
        setStatus("Motorcycle route calculated successfully.");
        updateInstructionDisplay();
      } catch (error) {
        console.error("[Navigation] Route calculation:", error);
        setStatus(error.message || "Motorcycle route calculation failed.");
      }
    }
    function updateInstructionDisplay() {
      if (!state.activeRoute || !state.activeRoute.legs) return;
      const maneuvers = state.activeRoute.legs.flatMap(
        (leg) => leg.maneuvers || []
      );
      const next = maneuvers[0];
      if (next) {
        $("navigationInstruction").textContent = next.instruction;
        $("navigationRemaining").textContent = `${next.length.toFixed(1)} km for this maneuver`;
      }
    }
    function startNavigation() {
      if (!state.activeRoute) {
        setStatus("Calculate a route before starting navigation.");
        return;
      }
      state.navigating = true;
      state.lastInstruction = -1;
      $("navigationStartButton").classList.add("hidden");
      $("navigationStopButton").classList.remove("hidden");
      setStatus("Navigation started. Waiting for GPS progress.");
    }
    function stopNavigation() {
      state.navigating = false;
      $("navigationStartButton").classList.remove("hidden");
      $("navigationStopButton").classList.add("hidden");
      setStatus("Navigation stopped.");
    }
    function onPositionUpdate(lat, lon, accuracy) {
      if (!state.navigating || !state.activeRoute) return;
      if (!Number.isFinite(accuracy) || accuracy > 40) return;
    }
    function toggleVoice() {
      state.voiceEnabled = !state.voiceEnabled;
      $("navigationVoiceButton").textContent = state.voiceEnabled ? "\u{1F50A} VOICE ON" : "\u{1F507} VOICE OFF";
    }
    function recenter() {
      const map = getContext().map;
      if (!map || !Number.isFinite(getContext().latitude) || !Number.isFinite(getContext().longitude)) return;
      state.following = true;
      map.setView([getContext().latitude, getContext().longitude], 17);
    }
    function onMapReady(map) {
      if (!map || map._rideNavigationDragBound) return;
      map._rideNavigationDragBound = true;
      map.on("dragstart", () => {
        state.following = false;
      });
    }
    function initialize() {
      $("navigationSearchButton").addEventListener("click", handleSearch);
      $("navigationSearchInput").addEventListener("keydown", (event) => {
        if (event.key === "Enter") handleSearch();
      });
      $("navigationStartButton").addEventListener("click", startNavigation);
      $("navigationStopButton").addEventListener("click", stopNavigation);
      $("navigationVoiceButton").addEventListener("click", toggleVoice);
      $("navigationRecenterButton").addEventListener("click", recenter);
      $("navigationAddStopButton").addEventListener("click", () => {
        $("navigationSearchInput").focus();
        setStatus("Search for the next stop.");
      });
    }
    window.rideNavigation = {
      initialize,
      onPositionUpdate,
      calculateRoute,
      addDestination,
      stopNavigation,
      shouldFollow: () => state.following,
      onMapReady,
      getState: () => state
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initialize, { once: true });
    } else {
      initialize();
    }
  })();
})();
