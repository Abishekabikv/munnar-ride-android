(() => {
  // www/navigation.js
  (() => {
    "use strict";
    const VALHALLA_URL = "https://valhalla1.openstreetmap.de/route";
    const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
    const state = {
      destinations: [],
      completedDestinations: [],
      completedStopCount: 0,
      totalStopCount: 0,
      stopEstimates: [],
      routeLayer: null,
      destinationMarkers: [],
      activeRoute: null,
      searching: false,
      lastSearchAt: 0,
      navigating: false,
      panelCollapsed: false,
      crewPanelExpanded: false,
      voiceEnabled: true,
      following: true,
      lastInstruction: -1,
      // Independent navigation-screen crew tracking.
      crewRiders: {},
      crewMarkers: {},
      crewFilter: "all",
      selectedCrewUid: null
    };
    const $ = (id) => document.getElementById(id);
    function getContext() {
      return typeof window.getMotorcycleNavigationContext === "function" ? window.getMotorcycleNavigationContext() : { latitude: null, longitude: null, heading: null, uid: null, map: null };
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
      if (window.googlePlaces?.isAvailable()) {
        return window.googlePlaces.autocomplete(query);
      }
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
        button.addEventListener("click", async () => {
          if (state.selectingPlace) return;
          clearTimeout(searchTimer);
          searchGeneration++;
          state.searching = false;
          $("navigationSearchButton").disabled = false;
          const selectionGeneration = searchGeneration;
          state.selectingPlace = true;
          button.disabled = true;
          try {
            let coordinates = place;
            if (place.placeId && window.googlePlaces?.isAvailable()) {
              setStatus("Retrieving Google place coordinates...");
              coordinates = await window.googlePlaces.fetchPlace(
                place.placeId
              );
            }
            const lat = Number(coordinates.lat);
            const lon = Number(coordinates.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
              throw new Error("Invalid destination coordinates.");
            }
            if (selectionGeneration !== searchGeneration) return;
            container.classList.add("hidden");
            $("navigationSearchInput").value = "";
            addDestination({
              lat,
              lon,
              name: place.name || place.display_name.split(",")[0],
              address: place.display_name
            });
          } catch (error) {
            console.error("[Navigation] Place selection:", error);
            setStatus(error.message || "Unable to select destination.");
          } finally {
            state.selectingPlace = false;
            button.disabled = false;
          }
        });
        container.appendChild(button);
      });
      container.classList.remove("hidden");
    }
    let searchTimer = null;
    let searchGeneration = 0;
    async function handleSearch() {
      clearTimeout(searchTimer);
      const input = $("navigationSearchInput");
      const query = input.value.trim();
      const generation = ++searchGeneration;
      const nativePlaces = Boolean(window.googlePlaces?.isAvailable());
      if (state.selectingPlace) return;
      if (!query || nativePlaces && query.length < 3) {
        $("navigationSearchResults").classList.add("hidden");
        $("navigationSearchButton").disabled = false;
        state.searching = false;
        return;
      }
      state.searching = true;
      $("navigationSearchButton").disabled = true;
      setStatus("Searching places...");
      try {
        const results = await searchPlaces(query);
        if (generation !== searchGeneration || input.value.trim() !== query || state.selectingPlace) return;
        showSearchResults(results);
        setStatus(`${results.length} places found.`);
      } catch (error) {
        if (generation !== searchGeneration) return;
        console.error("[Navigation] Place search:", error);
        setStatus(error.message || "Place search failed.");
      } finally {
        if (generation === searchGeneration) {
          state.searching = false;
          $("navigationSearchButton").disabled = false;
        }
      }
    }
    function cancelSearchSession() {
      clearTimeout(searchTimer);
      searchGeneration++;
      state.searching = false;
      $("navigationSearchInput").value = "";
      $("navigationSearchInput").blur();
      $("navigationSearchResults").replaceChildren();
      $("navigationSearchResults").classList.add("hidden");
      $("navigationSearchButton").disabled = false;
      document.body.classList.remove(
        "navigation-add-stop-active"
      );
      if (window.googlePlaces?.isAvailable()) {
        window.googlePlaces.resetSession().catch((error) => {
          console.error("[Google Places] Session reset:", error);
        });
      }
    }
    function scheduleAutocomplete() {
      if (!window.googlePlaces?.isAvailable()) return;
      clearTimeout(searchTimer);
      searchGeneration++;
      const query = $("navigationSearchInput").value.trim();
      $("navigationSearchResults").classList.add("hidden");
      $("navigationSearchButton").disabled = false;
      state.searching = false;
      if (query.length < 3) {
        if (!query.length) {
          cancelSearchSession();
        }
        setStatus("Enter at least 3 characters.");
        return;
      }
      setStatus("Searching Google Places...");
      searchTimer = setTimeout(handleSearch, 500);
    }
    function formatStopArrival(durationSeconds) {
      if (!Number.isFinite(durationSeconds) || durationSeconds < 0) return "--";
      const now = /* @__PURE__ */ new Date();
      const arrival = new Date(
        now.getTime() + durationSeconds * 1e3
      );
      const time = arrival.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      });
      return arrival.toDateString() === now.toDateString() ? time : `${arrival.toLocaleDateString([], {
        day: "numeric",
        month: "short"
      })} ${time}`;
    }
    function renderStopInformation() {
      const remaining = state.destinations;
      const completed = state.completedDestinations;
      const count = state.completedStopCount;
      const total = state.totalStopCount;
      const next = remaining[0];
      const final = remaining[remaining.length - 1];
      const estimate = state.stopEstimates.find(
        (item) => item.number === count + 1
      );
      $("navigationNextStopPanel").classList.toggle(
        "hidden",
        !next || total <= 1
      );
      $("navigationNextStopName").textContent = next?.name || "--";
      $("navigationNextStopNumber").textContent = next ? `${count + 1} of ${total}` : "--";
      $("navigationNextStopDistance").textContent = Number.isFinite(estimate?.distanceMeters) && estimate.distanceMeters >= 0 ? `${(estimate.distanceMeters / 1e3).toFixed(1)} km` : "-- km";
      $("navigationNextStopEta").textContent = Number.isFinite(estimate?.durationSeconds) && estimate.durationSeconds >= 0 ? formatDuration(estimate.durationSeconds) : "--";
      $("navigationNextStopArrival").textContent = formatStopArrival(estimate?.durationSeconds);
      $("navigationFinalDestination").classList.toggle(
        "hidden",
        !final
      );
      $("navigationFinalDestination").textContent = final ? `FINAL DESTINATION \xB7 ${final.name}` : "";
      $("navigationStopProgress").classList.toggle(
        "hidden",
        total <= 1
      );
      $("navigationStopProgressBar").style.width = `${total > 0 ? Math.min(100, count / total * 100) : 0}%`;
      $("navigationStopCount").textContent = total > 0 ? `${count} of ${total} completed` : `${remaining.length} destination(s)`;
      $("navigationCompletedStops").classList.toggle(
        "hidden",
        completed.length === 0
      );
      $("navigationCompletedStopsTitle").textContent = `Completed stops (${completed.length})`;
      const list = $("navigationCompletedStopsList");
      list.replaceChildren();
      completed.forEach((stop, index) => {
        const row = document.createElement("div");
        row.className = "flex items-center justify-between gap-2 text-xs";
        const name = document.createElement("span");
        name.className = "text-emerald-400 min-w-0 truncate";
        name.textContent = `\u2713 ${stop.number || index + 1}. ${stop.name || "Stop"}`;
        const time = document.createElement("span");
        time.className = "text-zinc-400 flex-none";
        time.textContent = Number.isFinite(stop.arrivedAt) && stop.arrivedAt > 0 ? new Date(stop.arrivedAt).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
          hour12: true
        }) : "";
        row.append(name, time);
        list.appendChild(row);
      });
    }
    function applyNativeStopState(data) {
      if (Array.isArray(data.destinations)) {
        state.destinations = data.destinations;
      }
      if (Array.isArray(data.completedDestinations)) {
        state.completedDestinations = data.completedDestinations;
      }
      if (Number.isInteger(data.completedStopCount)) {
        state.completedStopCount = data.completedStopCount;
      }
      state.totalStopCount = Number.isInteger(data.totalStopCount) ? data.totalStopCount : state.completedStopCount + state.destinations.length;
      state.stopEstimates = Array.isArray(data.stopEstimates) ? data.stopEstimates : [];
      renderStopInformation();
    }
    function resetStopInformation() {
      state.completedDestinations = [];
      state.completedStopCount = 0;
      state.totalStopCount = state.destinations.length;
      state.stopEstimates = [];
      renderStopInformation();
    }
    function renderDestinationList() {
      const container = $("navigationDestinationList");
      if (!container) return;
      container.replaceChildren();
      state.destinations.forEach((destination, index) => {
        const row = document.createElement("div");
        row.className = "flex items-center gap-2 rounded-lg bg-zinc-800 p-2";
        const label = document.createElement("span");
        label.className = "flex-1 min-w-0 text-xs text-white truncate";
        const isFinal = index === state.destinations.length - 1;
        const number = document.createElement("span");
        number.className = isFinal ? "flex-none w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center text-xs font-black" : "flex-none w-7 h-7 rounded-full bg-orange-500 text-black flex items-center justify-center text-xs font-black";
        number.textContent = String(state.completedStopCount + index + 1);
        row.appendChild(number);
        label.textContent = `${destination.name || "Destination"}${isFinal ? " (Final)" : ""}`;
        row.appendChild(label);
        const controls = [
          ["\u2191", "Move stop up", -1, index === 0 || isFinal],
          [
            "\u2193",
            "Move stop down",
            1,
            index >= state.destinations.length - 2
          ],
          ["\u2715", "Remove stop", 0, false]
        ];
        controls.forEach(([symbol, title, direction, disabled]) => {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = symbol;
          button.title = title;
          button.setAttribute("aria-label", title);
          button.className = "rounded-lg bg-zinc-700 text-white w-9 h-9 font-bold disabled:opacity-30";
          button.disabled = disabled || state.navigating || state.calculatingRoute || state.clearingRoute;
          button.addEventListener("click", async () => {
            if (state.calculatingRoute || state.clearingRoute || state.navigating) return;
            if (direction === 0) {
              if (state.destinations.length === 1) {
                await clearRoute();
                return;
              }
              state.destinations.splice(index, 1);
            } else {
              const target = index + direction;
              if (isFinal || target < 0 || target >= state.destinations.length - 1) return;
              [
                state.destinations[index],
                state.destinations[target]
              ] = [
                state.destinations[target],
                state.destinations[index]
              ];
            }
            state.activeRoute = null;
            $("navigationStartButton").disabled = true;
            $("navigationStopCount").textContent = `${state.destinations.length} destination(s)`;
            renderDestinationList();
            await calculateRoute();
            renderDestinationList();
          });
          row.appendChild(button);
        });
        container.appendChild(row);
      });
    }
    function addDestination(destination) {
      if (state.navigating) {
        setStatus("Stop navigation before editing destinations.");
        return;
      }
      if (state.calculatingRoute || state.clearingRoute) {
        setStatus("Please wait for the current route calculation.");
        return;
      }
      if (!Number.isFinite(destination.lat) || !Number.isFinite(destination.lon)) {
        setStatus("Invalid destination coordinates.");
        return;
      }
      const addingStop = document.body.classList.contains(
        "navigation-add-stop-active"
      );
      if (addingStop && state.destinations.length) {
        state.destinations.splice(
          state.destinations.length - 1,
          0,
          destination
        );
      } else {
        state.destinations = [destination];
      }
      state.activeRoute = null;
      $("navigationStartButton").disabled = true;
      document.body.classList.remove("navigation-add-stop-active");
      $("navigationRoutePanel").classList.remove("hidden");
      $("navigationStopCount").textContent = `${state.destinations.length} destination(s)`;
      renderDestinationList();
      setStatus(
        `${addingStop ? "Added stop" : "Selected"}: ${destination.name}. Calculating motorcycle route...`
      );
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
      if (state.navigating) {
        setStatus("Stop navigation before recalculating planned destinations.");
        return;
      }
      updateArrivalTime(null);
      resetStopInformation();
      $("navigationRouteDistance").textContent = "-- km";
      $("navigationRouteEta").textContent = "--";
      const map = getContext().map;
      const nativeMap = Boolean(window.googleNavigation?.isAvailable());
      if (!nativeMap && (!map || !Number.isFinite(getContext().latitude) || !Number.isFinite(getContext().longitude))) {
        setStatus("Waiting for a valid GPS location before routing.");
        return;
      }
      if (!state.destinations.length) return;
      if (nativeMap) {
        if (state.calculatingRoute) {
          setStatus("Please wait for the current route calculation.");
          return;
        }
        state.calculatingRoute = true;
        state.activeRoute = null;
        $("navigationStartButton").disabled = true;
        $("navigationAddStopButton").disabled = true;
        setStatus("Calculating Google two-wheeler route...");
        try {
          const result = await window.googleNavigation.setDestinations(
            state.destinations
          );
          state.activeRoute = {
            provider: "google",
            destinationCount: result.destinationCount
          };
          $("navigationRouteDistance").textContent = Number.isFinite(result.distanceMeters) && result.distanceMeters >= 0 ? `${(result.distanceMeters / 1e3).toFixed(1)} km` : "-- km";
          $("navigationRouteEta").textContent = Number.isFinite(result.durationSeconds) && result.durationSeconds >= 0 ? formatDuration(result.durationSeconds) : "--";
          $("navigationInstruction").textContent = state.navigating ? "Google navigation active." : "Google route ready.";
          $("navigationRemaining").textContent = state.navigating ? "Remaining route updated." : "Press START RIDE to begin guidance.";
          updateArrivalTime(result.durationSeconds);
          applyNativeStopState(result);
          setStatus("Google motorcycle route calculated successfully.");
        } catch (error) {
          console.error("[Google Navigation] Route calculation:", error);
          setStatus(
            error?.message || "Google motorcycle route calculation failed."
          );
        } finally {
          state.calculatingRoute = false;
          renderDestinationList();
          $("navigationStartButton").disabled = !state.activeRoute;
          $("navigationAddStopButton").disabled = false;
        }
        return;
      }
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
        if (map) {
          state.routeLayer = L.polyline(points, {
            color: "#10b981",
            weight: 6,
            opacity: 0.9
          }).addTo(map);
          state.destinations.forEach((destination) => {
            const marker = L.marker([destination.lat, destination.lon]).addTo(map).bindPopup(destination.name);
            state.destinationMarkers.push(marker);
          });
        }
        state.activeRoute = data.trip;
        const distance = data.trip.summary.length;
        const duration = data.trip.summary.time;
        $("navigationRouteDistance").textContent = `${distance.toFixed(1)} km`;
        $("navigationRouteEta").textContent = formatDuration(duration);
        if (map && state.routeLayer) {
          map.fitBounds(state.routeLayer.getBounds(), {
            padding: [35, 35]
          });
        }
        setStatus("Motorcycle route preview calculated successfully.");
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
    async function startNavigation() {
      if (state.startingNavigation || state.navigating) return;
      state.startingNavigation = true;
      $("navigationStartButton").disabled = true;
      try {
        await startNavigationInternal();
      } finally {
        state.startingNavigation = false;
        $("navigationStartButton").disabled = !state.activeRoute;
      }
    }
    async function startNavigationInternal() {
      if (!state.activeRoute || !state.destinations.length) {
        setStatus("Calculate a route before starting navigation.");
        return;
      }
      if (window.googleNavigation?.isAvailable()) {
        try {
          setStatus("Starting Live GPS...");
          if (typeof window.ensureLiveGpsStarted !== "function") {
            throw new Error("Live GPS startup is unavailable.");
          }
          await window.ensureLiveGpsStarted();
          setStatus("Starting Google two-wheeler navigation...");
          await window.googleNavigation.startGuidance();
        } catch (error) {
          console.error("[Google Navigation] Guidance start failed:", error);
          setStatus(error?.message || "Google Navigation could not start.");
          return;
        }
      }
      state.navigating = true;
      renderDestinationList();
      document.body.classList.add("navigation-guidance-active");
      setNavigationPanelCollapsed(true);
      setNavigationCrewExpanded(false);
      closeCrewRiderDetails();
      state.lastInstruction = -1;
      $("navigationStartButton").classList.add("hidden");
      $("navigationStopButton").classList.remove("hidden");
      setStatus(window.googleNavigation?.isAvailable() ? "Google motorcycle navigation started." : "Navigation started. Waiting for GPS progress.");
    }
    async function stopNavigation() {
      if (window.googleNavigation?.isAvailable()) {
        try {
          await window.googleNavigation.stopGuidance();
        } catch (error) {
          console.error("[Google Navigation] Stop guidance failed:", error);
          setStatus("Unable to stop navigation. Please retry.");
          return false;
        }
      }
      state.navigating = false;
      document.body.classList.remove(
        "navigation-guidance-active",
        "navigation-add-stop-active"
      );
      $("navigationStartButton").classList.remove("hidden");
      $("navigationStopButton").classList.add("hidden");
      setNavigationPanelCollapsed(false);
      renderDestinationList();
      setStatus("Navigation stopped.");
      return true;
    }
    function onPositionUpdate(lat, lon, accuracy, heading, speed) {
      const speedElement = $("navigationLiveSpeed");
      if (speedElement) {
        const validSpeed = Number.isFinite(speed) && speed >= 0 && Number.isFinite(accuracy) && accuracy <= 40;
        speedElement.textContent = validSpeed ? Math.round(speed * 3.6) : "--";
      }
      state.lastSpeedFixAt = Date.now();
      renderCrewMarkers();
      if (!state.navigating || !state.activeRoute) return;
      if (!Number.isFinite(accuracy) || accuracy > 40) return;
    }
    function updateArrivalTime(durationSeconds) {
      const element = $("navigationArrivalTime");
      if (!element) return;
      if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
        element.textContent = "--";
        return;
      }
      const now = /* @__PURE__ */ new Date();
      const arrival = new Date(
        now.getTime() + durationSeconds * 1e3
      );
      const time = arrival.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      });
      element.textContent = arrival.toDateString() === now.toDateString() ? time : `${arrival.toLocaleDateString([], {
        day: "numeric",
        month: "short"
      })} ${time}`;
    }
    async function restoreNavigationState() {
      if (window.googleNavigation?.isAvailable()) {
        const native = await window.googleNavigation.getNavigationState();
        if (typeof native.voiceEnabled === "boolean") {
          state.voiceEnabled = native.voiceEnabled;
        }
        const wasNavigating = state.navigating;
        state.navigating = native.guidanceActive === true;
        if (state.navigating && !wasNavigating) {
          state.panelCollapsed = true;
        }
        if (!state.navigating) {
          state.panelCollapsed = false;
        }
        if (native.routeReady || state.navigating || native.completedStopCount > 0) {
          applyNativeStopState(native);
        } else {
          resetStopInformation();
        }
        if (native.routeReady || state.navigating) {
          $("navigationRouteDistance").textContent = "-- km";
          $("navigationRouteEta").textContent = "--";
          updateArrivalTime(null);
          if (Array.isArray(native.destinations) && native.destinations.length) {
            state.destinations = native.destinations;
          }
          $("navigationStopCount").textContent = `${state.destinations.length} destination(s)`;
          if (Number.isFinite(native.distanceMeters) && native.distanceMeters >= 0) {
            $("navigationRouteDistance").textContent = `${(native.distanceMeters / 1e3).toFixed(1)} km`;
          }
          if (Number.isFinite(native.durationSeconds) && native.durationSeconds >= 0) {
            $("navigationRouteEta").textContent = formatDuration(native.durationSeconds);
            updateArrivalTime(native.durationSeconds);
          }
          if (!state.activeRoute) {
            state.activeRoute = {
              provider: "google",
              destinationCount: native.remainingWaypoints || 0
            };
          }
        } else {
          state.activeRoute = null;
          if (state.completedStopCount > 0 && state.destinations.length === 0) {
            $("navigationRouteDistance").textContent = "0.0 km";
            $("navigationRouteEta").textContent = "Arrived";
            $("navigationArrivalTime").textContent = "Arrived";
            $("navigationInstruction").textContent = "All destinations reached.";
            $("navigationRemaining").textContent = "";
          }
        }
      }
      document.body.classList.toggle(
        "navigation-guidance-active",
        state.navigating
      );
      $("navigationRoutePanel").classList.toggle(
        "hidden",
        !state.activeRoute && state.completedDestinations.length === 0
      );
      $("navigationStartButton").classList.toggle(
        "hidden",
        state.navigating
      );
      $("navigationStartButton").disabled = !state.activeRoute || !state.destinations.length || state.navigating;
      $("navigationStopButton").classList.toggle(
        "hidden",
        !state.navigating
      );
      setNavigationPanelCollapsed(state.panelCollapsed);
      renderVoiceState();
      renderDestinationList();
      if (state.navigating) {
        setStatus("Active navigation restored.");
      } else if (state.activeRoute) {
        setStatus("Route ready. Start ride when ready.");
      } else if (state.completedStopCount > 0 && state.destinations.length === 0) {
        setStatus("Ride completed. All destinations reached.");
      } else {
        setStatus("Search for a destination to calculate a motorcycle route.");
      }
    }
    function updateFloatingNavigationPosition() {
      const screen = $("motorcycleNavigationScreen");
      const controls = $("motorcycleNavigationControls");
      const crewPanel = $("navigationCrewPanel");
      const crewToggle = $("navigationCrewToggle");
      const crewExpanded = $("navigationCrewExpanded");
      const details = $("navigationCrewRiderDetails");
      if (!screen || !controls || !crewPanel || !crewToggle || !crewExpanded || !details || screen.classList.contains("hidden")) return;
      const screenRect = screen.getBoundingClientRect();
      const controlsRect = controls.getBoundingClientRect();
      function setLayoutValue(name, value) {
        const next = `${Math.round(value)}px`;
        if (screen.style.getPropertyValue(name) !== next) {
          screen.style.setProperty(name, next);
        }
      }
      const floatingBottom = Math.max(
        20,
        screenRect.bottom - controlsRect.top + 12
      );
      setLayoutValue(
        "--navigation-floating-bottom",
        floatingBottom
      );
      const floatingReserve = state.navigating ? 76 : 12;
      const availableBottom = controlsRect.top - floatingReserve;
      const toggleRect = crewToggle.getBoundingClientRect();
      const crewAvailableHeight = Math.max(
        0,
        availableBottom - toggleRect.bottom - 16
      );
      if (state.crewPanelExpanded && crewAvailableHeight < 70) {
        setNavigationCrewExpanded(false);
      }
      setLayoutValue(
        "--navigation-crew-height",
        Math.max(0, Math.min(220, crewAvailableHeight))
      );
      const crewRect = crewPanel.getBoundingClientRect();
      const detailsTop = crewRect.bottom + 10;
      const detailsAvailableHeight = Math.max(
        0,
        availableBottom - detailsTop
      );
      setLayoutValue(
        "--navigation-details-top",
        detailsTop
      );
      setLayoutValue(
        "--navigation-details-height",
        detailsAvailableHeight
      );
      if (!details.classList.contains("hidden") && detailsAvailableHeight < 80) {
        closeCrewRiderDetails();
      }
    }
    function setNavigationCrewExpanded(expanded) {
      state.crewPanelExpanded = Boolean(expanded);
      $("navigationCrewExpanded").classList.toggle(
        "hidden",
        !state.crewPanelExpanded
      );
      $("navigationCrewToggle").setAttribute(
        "aria-expanded",
        String(state.crewPanelExpanded)
      );
      $("navigationCrewToggle").setAttribute(
        "aria-label",
        state.crewPanelExpanded ? "Hide live crew tracking" : "Show live crew tracking"
      );
      $("navigationCrewChevron").textContent = state.crewPanelExpanded ? "CLOSE" : "LIVE";
      requestAnimationFrame(updateFloatingNavigationPosition);
    }
    function setNavigationPanelCollapsed(collapsed) {
      state.panelCollapsed = Boolean(collapsed);
      document.body.classList.toggle(
        "navigation-panel-collapsed",
        state.panelCollapsed
      );
      $("navigationPanelToggle").setAttribute(
        "aria-expanded",
        String(!state.panelCollapsed)
      );
      $("navigationPanelChevron").textContent = state.panelCollapsed ? "\u25B2" : "\u25BC";
      $("navigationPanelToggleLabel").textContent = state.panelCollapsed ? "Expand route details" : "Minimize route details";
      requestAnimationFrame(updateFloatingNavigationPosition);
    }
    function renderVoiceState() {
      const button = $("navigationVoiceButton");
      button.textContent = state.voiceEnabled ? "\u{1F50A} VOICE ON" : "\u{1F507} VOICE OFF";
      button.classList.toggle("bg-red-900", !state.voiceEnabled);
      button.setAttribute("aria-pressed", String(state.voiceEnabled));
    }
    async function toggleVoice() {
      if (state.voiceChanging) return;
      const button = $("navigationVoiceButton");
      const requestedVoice = !state.voiceEnabled;
      state.voiceChanging = true;
      button.disabled = true;
      try {
        if (window.googleNavigation?.isAvailable()) {
          const result = await window.googleNavigation.setMuted(
            !requestedVoice
          );
          if (typeof result?.voiceEnabled !== "boolean") {
            throw new Error("Native voice confirmation unavailable.");
          }
          state.voiceEnabled = result.voiceEnabled;
        } else {
          state.voiceEnabled = requestedVoice;
        }
        setStatus(state.voiceEnabled ? "Navigation voice enabled." : "Navigation voice muted.");
      } catch (error) {
        console.error("[Google Navigation] Voice setting failed:", error);
        setStatus("Could not update navigation voice setting.");
      } finally {
        renderVoiceState();
        state.voiceChanging = false;
        button.disabled = false;
      }
    }
    async function clearRoute() {
      if (state.calculatingRoute || state.clearingRoute) {
        setStatus("Please wait for the current route operation.");
        return;
      }
      state.clearingRoute = true;
      try {
        if (window.googleNavigation?.isAvailable()) {
          await window.googleNavigation.clearRoute();
        }
        cancelSearchSession();
        clearRouteLayers();
        state.destinations = [];
        resetStopInformation();
        renderDestinationList();
        state.activeRoute = null;
        state.navigating = false;
        state.following = true;
        state.lastInstruction = -1;
        document.body.classList.remove(
          "navigation-guidance-active",
          "navigation-add-stop-active"
        );
        $("navigationStopCount").textContent = "0 destinations";
        $("navigationRouteDistance").textContent = "-- km";
        $("navigationRouteEta").textContent = "--";
        updateArrivalTime(null);
        $("navigationInstruction").textContent = "Search for a new destination.";
        $("navigationRemaining").textContent = "";
        $("navigationStartButton").classList.remove("hidden");
        $("navigationStartButton").disabled = true;
        $("navigationStopButton").classList.add("hidden");
        $("navigationRoutePanel").classList.add("hidden");
        setNavigationPanelCollapsed(false);
        setStatus("Route cleared. Search for a new destination.");
      } catch (error) {
        console.error("[Navigation] Clear route:", error);
        setStatus(error.message || "Unable to clear route.");
      } finally {
        state.clearingRoute = false;
      }
    }
    async function showFullRoute() {
      if (!state.activeRoute || state.calculatingRoute) {
        setStatus("Calculate a route first.");
        return;
      }
      state.following = false;
      try {
        if (window.googleNavigation?.isAvailable()) {
          await window.googleNavigation.showFullRoute();
        } else if (state.routeLayer && getContext().map) {
          getContext().map.fitBounds(
            state.routeLayer.getBounds(),
            { padding: [35, 35] }
          );
        }
        setStatus("Route overview displayed.");
      } catch (error) {
        console.error("[Navigation] Route overview:", error);
        setStatus(error.message || "Route overview unavailable.");
      }
    }
    async function recenter() {
      const map = getContext().map;
      state.following = true;
      if (window.googleNavigation?.isAvailable()) {
        try {
          await window.googleNavigation.recenter();
        } catch (error) {
          console.error("[Google Navigation] Recenter failed:", error);
        }
        return;
      }
      if (!map || !Number.isFinite(getContext().latitude) || !Number.isFinite(getContext().longitude)) return;
      map.setView([getContext().latitude, getContext().longitude], 17);
    }
    function onMapReady(map) {
      if (!map || map._rideNavigationDragBound) return;
      map._rideNavigationDragBound = true;
      map.on("dragstart", () => {
        state.following = false;
      });
      renderCrewMarkers();
    }
    function haversineMeters(lat1, lon1, lat2, lon2) {
      const toRad = (value) => value * Math.PI / 180;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      return 6371e3 * 2 * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
      );
    }
    function bearingBetween(lat1, lon1, lat2, lon2) {
      const toRad = (value) => value * Math.PI / 180;
      const toDeg = (value) => value * 180 / Math.PI;
      const dLon = toRad(lon2 - lon1);
      const y = Math.sin(dLon) * Math.cos(toRad(lat2));
      const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
      return (toDeg(Math.atan2(y, x)) + 360) % 360;
    }
    function showCrewRiderDetails(uid, rider, distance) {
      state.selectedCrewUid = uid;
      const panel = $("navigationCrewRiderDetails");
      if (!panel) return;
      const context = getContext();
      const timestamp = Number(rider.updatedAt);
      const validTimestamp = Number.isFinite(timestamp) && timestamp > 0;
      const age = validTimestamp ? Math.max(0, Math.floor((Date.now() - timestamp) / 1e3)) : null;
      const offline = rider.status === "offline";
      const stale = age === null || age > 60;
      const status = offline ? "OFFLINE" : stale ? "STALE" : "ONLINE";
      const leader = String(rider.role || "").toLowerCase() === "leader";
      const speed = Number(rider.speed);
      const distanceText = Number.isFinite(distance) ? distance >= 1e3 ? `${(distance / 1e3).toFixed(2)} km` : `${Math.round(distance)} m` : "--";
      let direction = "Unavailable";
      if (Number.isFinite(distance) && distance < 15) {
        direction = "Nearby";
      } else if (Number.isFinite(context.latitude) && Number.isFinite(context.longitude) && Number.isFinite(context.heading) && rider.lat != null && rider.lon != null && Number.isFinite(Number(rider.lat)) && Number.isFinite(Number(rider.lon))) {
        const bearing = bearingBetween(
          context.latitude,
          context.longitude,
          Number(rider.lat),
          Number(rider.lon)
        );
        const delta = (bearing - context.heading + 540) % 360 - 180;
        direction = Math.abs(delta) <= 90 ? "\u2191 Ahead" : "\u2193 Behind";
      }
      const lastSeen = age === null ? "Unknown" : age < 60 ? `${age}s ago` : age < 3600 ? `${Math.floor(age / 60)}m ago` : `${Math.floor(age / 3600)}h ago`;
      $("navigationCrewRiderName").textContent = rider.name || "Crew rider";
      $("navigationCrewRiderInfo").textContent = leader ? "GROUP LEADER" : "CREW MEMBER";
      const statusElement = $("navigationRiderStatus");
      statusElement.textContent = status;
      statusElement.className = offline || stale ? "text-xs font-bold text-amber-400" : "text-xs font-bold text-emerald-400";
      $("navigationRiderSpeed").textContent = !offline && !stale && rider.speed != null && Number.isFinite(speed) && speed >= 0 ? `${Math.round(speed)} km/h` : "-- km/h";
      $("navigationRiderDistance").textContent = distanceText;
      $("navigationRiderDirection").textContent = direction;
      $("navigationRiderLastSeen").textContent = lastSeen;
      $("navigationRiderPlace").textContent = rider.place || "Location unavailable";
      panel.classList.remove("hidden");
      requestAnimationFrame(updateFloatingNavigationPosition);
    }
    function closeCrewRiderDetails() {
      state.selectedCrewUid = null;
      $("navigationCrewRiderDetails")?.classList.add("hidden");
    }
    function renderCrewMarkers() {
      const context = getContext();
      const map = context.map;
      const nativeMap = Boolean(window.googleNavigation?.isAvailable());
      if (!nativeMap && (!map || typeof L === "undefined")) return;
      const nativeMarkers = [];
      const ownPositionValid = Number.isFinite(context.latitude) && Number.isFinite(context.longitude);
      const visible = /* @__PURE__ */ new Set();
      let visibleCount = 0;
      let liveBikeCount = 0;
      Object.entries(state.crewRiders || {}).forEach(([uid, rider]) => {
        if (!rider || uid === context.uid) return;
        if (rider.lat == null || rider.lon == null || rider.lat === "" || rider.lon === "") return;
        const lat = Number(rider.lat);
        const lon = Number(rider.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
        const role = String(rider.role || "").toLowerCase();
        if (role === "pillion" || role === "follower") return;
        const isLeader = role === "leader";
        const updatedAt = Number(rider.updatedAt);
        const age = Date.now() - updatedAt;
        const stale = String(rider.status || "").toLowerCase() === "offline" || !Number.isFinite(updatedAt) || updatedAt <= 0 || age > 6e4 || age < -1e4;
        if (!stale) liveBikeCount++;
        if (state.crewFilter === "leader" && !isLeader) return;
        let distance = null;
        if (ownPositionValid) {
          distance = haversineMeters(
            context.latitude,
            context.longitude,
            lat,
            lon
          );
        }
        if (state.crewFilter === "ahead" || state.crewFilter === "behind") {
          if (!ownPositionValid || !Number.isFinite(context.heading)) return;
          const bearing = bearingBetween(
            context.latitude,
            context.longitude,
            lat,
            lon
          );
          const delta = (bearing - context.heading + 540) % 360 - 180;
          const isAhead = Math.abs(delta) <= 90;
          if (state.crewFilter === "ahead" && !isAhead) return;
          if (state.crewFilter === "behind" && isAhead) return;
        }
        visible.add(uid);
        visibleCount++;
        if (state.selectedCrewUid === uid) {
          showCrewRiderDetails(uid, rider, distance);
        }
        if (nativeMap) {
          nativeMarkers.push({
            uid,
            lat,
            lon,
            name: rider.name || "Crew rider",
            leader: isLeader,
            stale: Boolean(stale)
          });
          return;
        }
        const background = isLeader ? "#F59E0B" : "#2563EB";
        const border = isLeader ? "#FDE68A" : "#BFDBFE";
        const opacity = stale ? "0.5" : "1";
        const icon = L.divIcon({
          className: "navigation-crew-marker",
          html: `<div style="
          background:${background};border:2px solid ${border};
          border-radius:18px;padding:5px 8px;
          color:white;font-size:17px;white-space:nowrap;
          box-shadow:0 2px 8px #0009;opacity:${opacity};
        ">\u{1F3CD}\uFE0F <span style="font-size:10px;font-weight:bold">
          ${isLeader ? "LEADER" : "CREW"}
        </span></div>`,
          iconSize: [82, 34],
          iconAnchor: [41, 17]
        });
        let marker = state.crewMarkers[uid];
        if (!marker) {
          marker = L.marker([lat, lon], {
            icon,
            title: rider.name || "Crew rider"
          }).addTo(map);
          marker.on("click", () => {
            const current = state.crewRiders[uid];
            if (!current) return;
            const currentContext = getContext();
            const d = Number.isFinite(currentContext.latitude) && Number.isFinite(currentContext.longitude) ? haversineMeters(
              currentContext.latitude,
              currentContext.longitude,
              Number(current.lat),
              Number(current.lon)
            ) : null;
            showCrewRiderDetails(uid, current, d);
          });
          state.crewMarkers[uid] = marker;
        } else {
          marker.setLatLng([lat, lon]);
          marker.setIcon(icon);
        }
      });
      if (state.selectedCrewUid && !visible.has(state.selectedCrewUid)) {
        closeCrewRiderDetails();
      }
      if (nativeMap) {
        window.googleNavigation.updateCrewMarkers(nativeMarkers).catch((error) => {
          console.error("[Google Navigation] Crew marker update failed:", error);
        });
      } else {
        Object.keys(state.crewMarkers).forEach((uid) => {
          if (!visible.has(uid)) {
            map.removeLayer(state.crewMarkers[uid]);
            delete state.crewMarkers[uid];
          }
        });
      }
      if ($("navigationCrewCount")) {
        const count = String(liveBikeCount);
        if ($("navigationCrewCount").textContent !== count) {
          $("navigationCrewCount").textContent = count;
        }
        $("navigationCrewToggle").title = `${liveBikeCount} live motorcycles, ${visibleCount} visible`;
      }
      if ($("navigationCrewStatus")) {
        $("navigationCrewStatus").textContent = state.crewFilter === "ahead" || state.crewFilter === "behind" ? Number.isFinite(context.heading) ? "Direction based on your GPS heading" : "Heading unavailable \u2014 move to get GPS direction" : "Leader highlighted \xB7 Tap a rider for details";
      }
    }
    function handleNativeCrewMarkerClick(uid) {
      const rider = state.crewRiders[uid];
      if (!rider) return;
      const context = getContext();
      const distance = Number.isFinite(context.latitude) && Number.isFinite(context.longitude) ? haversineMeters(
        context.latitude,
        context.longitude,
        Number(rider.lat),
        Number(rider.lon)
      ) : null;
      showCrewRiderDetails(uid, rider, distance);
    }
    function updateCrew(riders) {
      state.crewRiders = riders && typeof riders === "object" ? riders : {};
      renderCrewMarkers();
    }
    function setCrewFilter(filter) {
      if (!["all", "leader", "ahead", "behind"].includes(filter)) return;
      state.crewFilter = filter;
      document.querySelectorAll("[data-crew-filter]").forEach((button) => {
        const active = button.dataset.crewFilter === filter;
        button.classList.toggle("bg-emerald-500", active);
        button.classList.toggle("text-black", active);
        button.classList.toggle("bg-zinc-800", !active);
      });
      const details = $("navigationCrewRiderDetails");
      if (details) details.classList.add("hidden");
      renderCrewMarkers();
    }
    window.setNavigationCrewFilter = setCrewFilter;
    function initialize() {
      if (window.googleNavigation?.isAvailable()) {
        window.googleNavigation.onDestinationArrival((data) => {
          const reached = Array.isArray(data.completedDestinations) ? data.completedDestinations[data.completedDestinations.length - 1] : state.destinations[0];
          applyNativeStopState(data);
          renderDestinationList();
          if (data.completed) {
            state.navigating = false;
            state.activeRoute = null;
            state.destinations = [];
            document.body.classList.remove(
              "navigation-guidance-active",
              "navigation-add-stop-active"
            );
            $("navigationRouteDistance").textContent = "0.0 km";
            $("navigationRouteEta").textContent = "Arrived";
            $("navigationArrivalTime").textContent = "Arrived";
            $("navigationInstruction").textContent = "All destinations reached.";
            $("navigationRemaining").textContent = "";
            renderStopInformation();
            $("navigationStartButton").classList.remove("hidden");
            $("navigationStartButton").disabled = true;
            $("navigationStopButton").classList.add("hidden");
            setNavigationPanelCollapsed(false);
            setStatus("Destination reached. Ride completed!");
          } else {
            setStatus(
              `Reached ${reached?.name || "waypoint"}. Continuing to next stop.`
            );
          }
        });
        window.googleNavigation.onRouteProgress((data) => {
          if (state.calculatingRoute || state.clearingRoute || !state.navigating && !state.startingNavigation) return;
          applyNativeStopState(data);
          if (Number.isFinite(data.distanceMeters) && data.distanceMeters >= 0) {
            $("navigationRouteDistance").textContent = `${(data.distanceMeters / 1e3).toFixed(1)} km`;
          }
          if (Number.isFinite(data.durationSeconds) && data.durationSeconds >= 0) {
            $("navigationRouteEta").textContent = formatDuration(data.durationSeconds);
            updateArrivalTime(data.durationSeconds);
          }
        });
      }
      if (window.googleNavigation?.isAvailable()) {
        window.googleNavigation.onCrewMarkerClick(handleNativeCrewMarkerClick);
      }
      $("navigationSearchButton").addEventListener("click", handleSearch);
      $("navigationSearchInput").addEventListener(
        "input",
        scheduleAutocomplete
      );
      $("navigationSearchInput").addEventListener("keydown", (event) => {
        if (event.key === "Enter") handleSearch();
      });
      $("navigationStartButton").addEventListener("click", startNavigation);
      $("navigationStopButton").addEventListener("click", stopNavigation);
      $("navigationVoiceButton").addEventListener("click", toggleVoice);
      $("navigationRecenterButton").addEventListener("click", recenter);
      $("navigationFloatingRecenter").addEventListener(
        "click",
        recenter
      );
      $("navigationCrewToggle").addEventListener("click", () => {
        setNavigationCrewExpanded(!state.crewPanelExpanded);
        if (!state.crewPanelExpanded) {
          closeCrewRiderDetails();
        }
      });
      $("navigationPanelToggle").addEventListener("click", () => {
        if (!state.navigating) return;
        setNavigationPanelCollapsed(!state.panelCollapsed);
      });
      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(
          updateFloatingNavigationPosition
        );
        [
          "motorcycleNavigationScreen",
          "motorcycleNavigationControls",
          "navigationCrewPanel",
          "navigationCrewExpanded",
          "navigationCrewRiderDetails"
        ].forEach((id) => {
          const element = $(id);
          if (element) observer.observe(element);
        });
      }
      window.addEventListener(
        "resize",
        updateFloatingNavigationPosition
      );
      $("navigationRiderClose").addEventListener(
        "click",
        closeCrewRiderDetails
      );
      $("navigationOverviewButton").addEventListener(
        "click",
        showFullRoute
      );
      $("navigationClearButton").addEventListener(
        "click",
        clearRoute
      );
      $("navigationAddStopButton").addEventListener("click", () => {
        document.body.classList.add("navigation-add-stop-active");
        $("navigationSearchInput").focus();
        setStatus("Search for the next stop.");
      });
    }
    window.rideNavigation = {
      initialize,
      restoreNavigationState,
      refreshLayout: updateFloatingNavigationPosition,
      cancelSearchSession,
      onPositionUpdate,
      calculateRoute,
      addDestination,
      stopNavigation,
      shouldFollow: () => state.following,
      onMapReady,
      updateCrew,
      setCrewFilter,
      getState: () => state
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initialize, { once: true });
    } else {
      initialize();
    }
  })();
})();
