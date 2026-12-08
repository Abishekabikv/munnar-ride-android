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
    window.googleNavigation = {
      isAvailable: () => Boolean(plugin),
      showMap: async () => {
        if (!plugin) throw new Error("Native Google Navigation is unavailable.");
        return plugin.showMap();
      },
      hideMap: async () => {
        if (plugin) return plugin.hideMap();
      },
      setDestinations: async (destinations) => {
        if (!plugin) throw new Error("Native Google Navigation is unavailable.");
        return plugin.setDestinations({
          destinations: destinations.map((item) => ({
            lat: Number(item.lat),
            lon: Number(item.lon)
          }))
        });
      },
      stopGuidance: async () => {
        if (plugin) return plugin.stopGuidance();
      },
      setMuted: async (muted) => {
        if (plugin) return plugin.setMuted({ muted: Boolean(muted) });
      },
      recenter: async () => {
        if (plugin) return plugin.recenter();
      },
      updateCrewMarkers: async (riders) => {
        if (plugin) return plugin.updateCrewMarkers({ riders });
      },
      onCrewMarkerClick: (callback) => {
        if (!plugin) return null;
        return plugin.addListener("crewMarkerClick", (event) => {
          if (event && event.uid) callback(event.uid);
        });
      }
    };
  })();
})();
