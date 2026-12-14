import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

// État transmis au site (voir NativePushBridge côté notariact.com).
export type PushState = {
  token: string | null;
  permission: 'granted' | 'denied' | 'undetermined';
  provider: 'expo';
};

export const EMPTY_PUSH_STATE: PushState = {
  token: null,
  permission: 'undetermined',
  provider: 'expo',
};

// Une notification reçue pendant que l'app est ouverte s'affiche quand même.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function projectId(): string | undefined {
  return (
    Constants?.expoConfig?.extra?.eas?.projectId ??
    Constants?.easConfig?.projectId ??
    undefined
  );
}

function permissionOf(
  status: Notifications.NotificationPermissionsStatus,
): PushState['permission'] {
  const ios = status.ios?.status;
  if (
    status.granted ||
    ios === Notifications.IosAuthorizationStatus.AUTHORIZED ||
    ios === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    ios === Notifications.IosAuthorizationStatus.EPHEMERAL
  ) {
    return 'granted';
  }
  if (status.canAskAgain === false || ios === Notifications.IosAuthorizationStatus.DENIED) {
    return 'denied';
  }
  return 'undetermined';
}

async function tokenOrNull(): Promise<string | null> {
  try {
    const id = projectId();
    const result = await Notifications.getExpoPushTokenAsync(id ? { projectId: id } : undefined);
    return typeof result.data === 'string' && result.data.length > 0 ? result.data : null;
  } catch {
    // Hors ligne ou service indisponible : le site redemandera l'état plus tard.
    return null;
  }
}

/**
 * Lit l'état des notifications. Avec `ask`, pose la question à l'utilisateur
 * si iOS ne l'a encore jamais posée (iOS ne l'affiche qu'une seule fois).
 */
export async function readPushState(ask: boolean): Promise<PushState> {
  try {
    let status = await Notifications.getPermissionsAsync();
    let permission = permissionOf(status);

    if (ask && permission === 'undetermined') {
      status = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      permission = permissionOf(status);
    }

    const token = permission === 'granted' ? await tokenOrNull() : null;
    return { token, permission, provider: 'expo' };
  } catch {
    return EMPTY_PUSH_STATE;
  }
}

/**
 * Chemin interne à ouvrir pour une notification, ou null.
 * N'accepte que des chemins du site ("/contracts/..."), jamais une adresse externe.
 */
export function pathFromNotificationData(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const url = (data as Record<string, unknown>).url;
  if (typeof url !== 'string') return null;
  return safeInternalPath(url);
}

export function safeInternalPath(url: string): string | null {
  const value = url.trim();
  if (value.length === 0 || value.length > 2000) return null;

  const absolute = /^https:\/\/(?:www\.)?notariact\.com(\/[^\s]*)?$/i.exec(value);
  const path = absolute ? absolute[1] ?? '/' : value;

  if (!path.startsWith('/') || path.startsWith('//')) return null;
  if (/[\s\\]/.test(path)) return null;
  return path;
}

export function clearBadge(): void {
  Notifications.setBadgeCountAsync(0).catch(() => undefined);
}

export { Notifications };
