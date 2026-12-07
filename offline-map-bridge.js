import { registerPlugin, Capacitor } from '@capacitor/core';

const OfflineMap = registerPlugin('OfflineMap');

window.openNativeOfflineMap = async function () {
  if (!Capacitor.isNativePlatform()) {
    alert('Offline Map is available in the Android app.');
    return;
  }

  try {
    await OfflineMap.openMap();
  } catch (error) {
    console.error('Unable to open offline map:', error);
    alert('Unable to open Offline Map. Please try again.');
  }
};
