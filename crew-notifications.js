import { LocalNotifications } from '@capacitor/local-notifications';

window.crewNativeNotifications = {
  async requestPermission() {
    try {
      let permission = await LocalNotifications.checkPermissions();

      if (permission.display !== 'granted') {
        permission = await LocalNotifications.requestPermissions();
      }

      return permission.display === 'granted';
    } catch (error) {
      console.error('Notification permission error:', error);
      return false;
    }
  },

  async show(name, distance) {
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2147483647),
            title: '⚠️ Rider Separation Alert',
            body: `${name} is ${distance.toFixed(2)} km away from the Leader.`,
            schedule: {
  at: new Date(Date.now() + 1000),
  repeats: false
},
isExactNotification: false,
            ongoing: true,
            autoCancel: true,
            extra: { type: 'crew-separation' }
          }
        ]
      });

      return true;
    } catch (error) {
      console.error('Native notification failed:', error);
      return false;
    }
  }
};

