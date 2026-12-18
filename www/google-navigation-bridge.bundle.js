(() => {
  // www/google-navigation-bridge.js
  (() => {
    "use strict";
    const capacitor = window.Capacitor;
    const isNative = Boolean(
      capacitor && typeof capacitor.isNativePlatform === "function" && capacitor.isNativePlatform()
    );
    let plugin = null;
    if (isNative && typeof capacitor.registerPlugin === "function") {
      plugin = capacitor.registerPlugin("GoogleNavigation");
    }
    let touchFrame = 0;
    let touchObserver = null;
    let touchResizeObserver = null;
    let touchActive = false;
    let lastTouchSignature = "";
    function getVisibleTouchRegion(element, screen) {
      if (!element.getClientRects().length) return null;
      const rect = element.getBoundingClientRect();
      let left = Math.max(0, rect.left);
      let top = Math.max(0, rect.top);
      let right = Math.min(window.innerWidth, rect.right);
      let bottom = Math.min(window.innerHeight, rect.bottom);
      let parent = element.parentElement;
      while (parent) {
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden") {
          return null;
        }
        const bounds = parent.getBoundingClientRect();
        if (/(hidden|clip|auto|scroll)/.test(style.overflowX)) {
          left = Math.max(left, bounds.left);
          right = Math.min(right, bounds.right);
        }
        if (/(hidden|clip|auto|scroll)/.test(style.overflowY)) {
          top = Math.max(top, bounds.top);
          bottom = Math.min(bottom, bounds.bottom);
        }
        if (parent === screen) break;
        parent = parent.parentElement;
      }
      if (right <= left || bottom <= top) return null;
      return {
        left: Math.round(left),
        top: Math.round(top),
        right: Math.round(right),
        bottom: Math.round(bottom)
      };
    }
    function updateTouchRegions() {
      if (!plugin || !touchActive) return;
      cancelAnimationFrame(touchFrame);
      touchFrame = requestAnimationFrame(() => {
        if (!touchActive) return;
        const screen = document.getElementById(
          "motorcycleNavigationScreen"
        );
        if (!screen || screen.classList.contains("hidden")) return;
        const elements = screen.querySelectorAll(
          "button, input, summary, #navigationSearchResults, #navigationSearchCard, #navigationRoutePanel, #navigationCrewExpanded, #navigationCrewRiderDetails"
        );
        const regions = [];
        elements.forEach((element) => {
          const region = getVisibleTouchRegion(element, screen);
          if (region) regions.push(region);
        });
        const controls = document.getElementById(
          "motorcycleNavigationControls"
        );
        const controlsRect = controls?.getBoundingClientRect();
        const bottomPadding = controls && controls.getClientRects().length && controlsRect ? Math.min(
          window.innerHeight * 0.48,
          Math.max(
            0,
            window.innerHeight - controlsRect.top + 12
          )
        ) : 0;
        const payload = {
          viewportWidth: window.innerWidth,
          bottomPadding: Math.round(bottomPadding),
          regions
        };
        const signature = JSON.stringify(payload);
        if (signature === lastTouchSignature) return;
        lastTouchSignature = signature;
        plugin.updateTouchRegions(payload).catch((error) => {
          if (lastTouchSignature === signature) {
            lastTouchSignature = "";
          }
          console.error("[Navigation Touch]", error);
        });
      });
    }
    function startTouchTracking() {
      stopTouchTracking();
      touchActive = true;
      const screen = document.getElementById(
        "motorcycleNavigationScreen"
      );
      if (!screen) return;
      touchObserver = new MutationObserver(updateTouchRegions);
      touchObserver.observe(screen, {
        attributes: true,
        childList: true,
        subtree: true
      });
      if (typeof ResizeObserver !== "undefined") {
        touchResizeObserver = new ResizeObserver(
          updateTouchRegions
        );
        [
          "motorcycleNavigationScreen",
          "motorcycleNavigationControls",
          "navigationRoutePanel",
          "navigationCrewPanel",
          "navigationCrewExpanded",
          "navigationCrewRiderDetails"
        ].forEach((id) => {
          const element = document.getElementById(id);
          if (element) touchResizeObserver.observe(element);
        });
      }
      window.addEventListener("resize", updateTouchRegions);
      screen.addEventListener("scroll", updateTouchRegions, true);
      window.visualViewport?.addEventListener(
        "resize",
        updateTouchRegions
      );
      updateTouchRegions();
    }
    function stopTouchTracking() {
      touchActive = false;
      lastTouchSignature = "";
      cancelAnimationFrame(touchFrame);
      if (touchResizeObserver) {
        touchResizeObserver.disconnect();
        touchResizeObserver = null;
      }
      if (touchObserver) {
        touchObserver.disconnect();
        touchObserver = null;
      }
      window.removeEventListener("resize", updateTouchRegions);
      document.getElementById("motorcycleNavigationScreen")?.removeEventListener("scroll", updateTouchRegions, true);
      window.visualViewport?.removeEventListener(
        "resize",
        updateTouchRegions
      );
    }
    let handlingNavigationOpen = false;
    async function handleNavigationOpenRequest() {
      if (!plugin || handlingNavigationOpen) return;
      if (document.visibilityState === "hidden") return;
      handlingNavigationOpen = true;
      try {
        if (typeof window.openMotorcycleNavigation !== "function") {
          return;
        }
        const result = await plugin.consumeNavigationOpenRequest();
        if (!result?.pending) return;
        const screen = document.getElementById(
          "motorcycleNavigationScreen"
        );
        if (screen && !screen.classList.contains("hidden")) {
          await window.rideNavigation?.restoreNavigationState();
          return;
        }
        await window.openMotorcycleNavigation();
      } catch (error) {
        console.error("[Navigation Resume]", error);
      } finally {
        handlingNavigationOpen = false;
      }
    }
    if (plugin) {
      plugin.addListener(
        "navigationOpenRequested",
        handleNavigationOpenRequest
      ).catch((error) => {
        console.error("[Navigation Intent Listener]", error);
      });
      plugin.addListener(
        "navigationActivityResumed",
        handleNavigationOpenRequest
      ).catch((error) => {
        console.error("[Navigation Resume Listener]", error);
      });
    }
    window.addEventListener(
      "load",
      handleNavigationOpenRequest
    );
    window.addEventListener(
      "focus",
      handleNavigationOpenRequest
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "visible") {
          handleNavigationOpenRequest();
        }
      }
    );
    window.googleNavigation = {
      isAvailable: () => Boolean(plugin),
      showMap: async () => {
        if (!plugin) throw new Error("Native Google Navigation is unavailable.");
        const result = await plugin.showMap();
        startTouchTracking();
        return result;
      },
      hideMap: async () => {
        stopTouchTracking();
        if (plugin) return plugin.hideMap();
      },
      setDestinations: async (destinations) => {
        if (!plugin) throw new Error("Native Google Navigation is unavailable.");
        return plugin.setDestinations({
          destinations: destinations.map((item) => ({
            lat: Number(item.lat),
            lon: Number(item.lon),
            name: String(item.name || "Destination"),
            address: String(item.address || "")
          }))
        });
      },
      startGuidance: async () => {
        if (!plugin) {
          throw new Error("Native Google Navigation is unavailable.");
        }
        return plugin.startGuidance();
      },
      stopGuidance: async () => {
        if (plugin) return plugin.stopGuidance();
      },
      clearRoute: async () => {
        if (!plugin) {
          throw new Error("Native navigation unavailable.");
        }
        return plugin.clearRoute();
      },
      getNavigationState: async () => {
        if (!plugin) {
          throw new Error("Native navigation unavailable.");
        }
        return plugin.getNavigationState();
      },
      setMuted: async (muted) => {
        if (plugin) return plugin.setMuted({ muted: Boolean(muted) });
      },
      recenter: async () => {
        if (plugin) return plugin.recenter();
      },
      showFullRoute: async () => {
        if (!plugin) {
          throw new Error("Native navigation unavailable.");
        }
        return plugin.showFullRoute();
      },
      updateCrewMarkers: async (riders) => {
        if (plugin) return plugin.updateCrewMarkers({ riders });
      },
      onDestinationArrival: (callback) => {
        if (!plugin) return null;
        return plugin.addListener("destinationArrival", callback);
      },
      onRouteProgress: (callback) => {
        if (!plugin) return null;
        return plugin.addListener("routeProgress", callback);
      },
      onCrewMarkerClick: (callback) => {
        if (!plugin) return null;
        return plugin.addListener("crewMarkerClick", (event) => {
          if (event && event.uid) callback(event.uid);
        });
      }
    };
  })();
  (() => {
    "use strict";
    const capacitor = window.Capacitor;
    const isNative = Boolean(
      capacitor && typeof capacitor.isNativePlatform === "function" && capacitor.isNativePlatform()
    );
    const placesPlugin = isNative && typeof capacitor.registerPlugin === "function" ? capacitor.registerPlugin("GooglePlaces") : null;
    window.googlePlaces = {
      isAvailable() {
        return Boolean(
          placesPlugin && capacitor.isPluginAvailable("GooglePlaces")
        );
      },
      async autocomplete(query) {
        if (!placesPlugin) {
          throw new Error("Google Places is unavailable.");
        }
        const context = window.getMotorcycleNavigationContext?.() || {};
        const options = {
          query: query.trim()
        };
        if (Number.isFinite(context.latitude) && Number.isFinite(context.longitude)) {
          options.lat = context.latitude;
          options.lon = context.longitude;
        }
        const response = await placesPlugin.autocomplete(options);
        return response.results || [];
      },
      async fetchPlace(placeId) {
        if (!placesPlugin) {
          throw new Error("Google Places is unavailable.");
        }
        return placesPlugin.fetchPlace({ placeId });
      },
      async resetSession() {
        if (placesPlugin) {
          return placesPlugin.resetSession();
        }
      }
    };
  })();
})();
