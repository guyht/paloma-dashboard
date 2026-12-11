export interface AnchorDeviceAlerts {
  notifications: boolean;
  vibration: boolean;
}

export async function requestAnchorDeviceAlerts(): Promise<AnchorDeviceAlerts> {
  let notifications = false;
  if (typeof Notification !== 'undefined') {
    try {
      notifications = Notification.permission === 'granted' ||
        (Notification.permission === 'default' && await Notification.requestPermission() === 'granted');
    } catch {
      // Some browsers expose the API outside the contexts where it can be used.
    }
  }
  return { notifications, vibration: typeof navigator.vibrate === 'function' };
}

export function showAnchorDeviceAlert(channels: AnchorDeviceAlerts, body: string, blind: boolean) {
  const title = 'Paloma Helm · Anchor watch';
  const controller = new AbortController();
  let dismiss: (() => void) | undefined;
  const vibrated = channels.vibration && navigator.vibrate(blind ? [180, 140, 180] : 600);

  async function notify() {
    if (!channels.notifications || Notification.permission !== 'granted') return;
    const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    const tag = 'paloma-anchor-watch:' + id;
    const options: NotificationOptions = { body, tag, silent: true };
    const registration = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
    if (controller.signal.aborted) return;
    if (registration?.active) {
      try {
        await registration.showNotification(title, options);
        dismiss = () => {
          void registration.getNotifications({ tag }).then(notifications => {
            for (const notification of notifications) notification.close();
          }).catch(() => {});
        };
        // Dismiss a notification that finished posting after acknowledgement.
        if (controller.signal.aborted) dismiss();
        return;
      } catch {
        if (controller.signal.aborted) return;
      }
    }

    // Use a page notification where the service worker is unavailable.
    try {
      const notification = new Notification(title, options);
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      dismiss = () => notification.close();
    } catch {
      // The watch band and separately enabled sound remain available.
    }
  }
  void notify().catch(() => {});
  return () => {
    controller.abort();
    if (vibrated) navigator.vibrate(0);
    dismiss?.();
  };
}
