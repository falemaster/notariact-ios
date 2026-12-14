import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import type {
  ShouldStartLoadRequest,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
} from 'react-native-webview/lib/WebViewTypes';

import {
  clearBadge,
  EMPTY_PUSH_STATE,
  Notifications,
  pathFromNotificationData,
  readPushState,
  type PushState,
} from './push';

// Le type par défaut du composant (WebView<undefined>) réduit ses props à never.
type Shell = WebView<{}>;

// La coque affiche le site publié : chaque publication met l'app à jour.
const HOME_URL = 'https://notariact.com/';
const APP_HOSTS = ['notariact.com', 'www.notariact.com'];

// Signal lu par le site (src/lib/platform.ts) pour activer la navigation mobile.
const USER_AGENT_TAG = 'NotariactApp/1.0 (ios)';

const NATIVE_FLAG = `
  window.NotariactNative = { platform: 'ios', shell: 'expo', version: '1.1.0' };
  true;
`;

// Transmet l'état des notifications au site (objet + événement "notariact:push").
function pushStateScript(state: PushState): string {
  const json = JSON.stringify(state);
  return `
    (function () {
      try {
        window.NotariactNative = window.NotariactNative || {};
        window.NotariactNative.push = ${json};
        window.dispatchEvent(new CustomEvent('notariact:push', { detail: ${json} }));
      } catch (e) {}
    })();
    true;
  `;
}

// Ouvre un écran du site : navigation interne si le site l'expose, sinon rechargement.
function navigateScript(path: string): string {
  const json = JSON.stringify(path);
  return `
    (function () {
      try {
        if (typeof window.__notariactNavigate === 'function') {
          window.__notariactNavigate(${json});
        } else {
          window.location.assign(${json});
        }
      } catch (e) {}
    })();
    true;
  `;
}

function hostOf(url: string): string | null {
  const match = /^https?:\/\/([^/?#:]+)/i.exec(url);
  return match ? match[1].toLowerCase() : null;
}

export default function App() {
  const webRef = useRef<Shell>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const loadedRef = useRef(false);
  const pushRef = useRef<PushState>(EMPTY_PUSH_STATE);
  const pendingPathRef = useRef<string | null>(null);
  const handledRef = useRef<string | null>(null);

  const sendPushState = useCallback(async (ask: boolean) => {
    pushRef.current = await readPushState(ask);
    if (loadedRef.current) {
      webRef.current?.injectJavaScript(pushStateScript(pushRef.current));
    }
  }, []);

  const openPath = useCallback((path: string) => {
    if (loadedRef.current) {
      webRef.current?.injectJavaScript(navigateScript(path));
    } else {
      // La page n'est pas encore prête : on ouvrira l'écran à la fin du chargement.
      pendingPathRef.current = path;
    }
  }, []);

  const onResponse = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handledRef.current === id) return;
      handledRef.current = id;
      const path = pathFromNotificationData(response.notification.request.content.data);
      if (path) openPath(path);
      // Évite de rouvrir le même écran au prochain lancement.
      Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    },
    [openPath],
  );

  useEffect(() => {
    clearBadge();
    sendPushState(false);

    // App ouverte en touchant une notification.
    Notifications.getLastNotificationResponseAsync()
      .then(onResponse)
      .catch(() => undefined);

    const responses = Notifications.addNotificationResponseReceivedListener(onResponse);
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        clearBadge();
        // L'utilisateur a pu changer l'autorisation dans Réglages.
        sendPushState(false);
      }
    });

    return () => {
      responses.remove();
      appState.remove();
    };
  }, [onResponse, sendPushState]);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let message: { type?: unknown } | null = null;
      try {
        message = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (!message || typeof message !== 'object') return;
      if (message.type === 'push:request') sendPushState(true);
      else if (message.type === 'push:status') sendPushState(false);
    },
    [sendPushState],
  );

  const onLoadEnd = useCallback(() => {
    loadedRef.current = true;
    setReady(true);
    webRef.current?.injectJavaScript(pushStateScript(pushRef.current));
    const path = pendingPathRef.current;
    if (path) {
      pendingPathRef.current = null;
      webRef.current?.injectJavaScript(navigateScript(path));
    }
  }, []);

  const onShouldStart = useCallback((req: ShouldStartLoadRequest) => {
    const { url } = req;

    // Les cadres internes (aperçus PDF, etc.) se chargent normalement.
    if (req.isTopFrame === false) return true;

    if (/^(about:|blob:|data:)/i.test(url)) return true;

    const host = hostOf(url);
    if (host && APP_HOSTS.includes(host)) return true;

    // Tout le reste (liens externes, mailto, tel) s'ouvre hors de l'app.
    Linking.openURL(url).catch(() => undefined);
    return false;
  }, []);

  const retry = useCallback(() => {
    setFailed(false);
    setReady(false);
    webRef.current?.reload();
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <WebView<{}>
        ref={webRef}
        source={{ uri: HOME_URL }}
        style={styles.web}
        applicationNameForUserAgent={USER_AGENT_TAG}
        injectedJavaScriptBeforeContentLoaded={NATIVE_FLAG}
        onShouldStartLoadWithRequest={onShouldStart}
        onLoadStart={() => {
          loadedRef.current = false;
        }}
        onLoadEnd={onLoadEnd}
        onMessage={onMessage}
        onError={() => setFailed(true)}
        onHttpError={(e: WebViewHttpErrorEvent) => {
          if (e.nativeEvent.statusCode >= 500) setFailed(true);
        }}
        onContentProcessDidTerminate={() => webRef.current?.reload()}
        // Le site gère lui-même l'encoche et la barre d'accueil (viewport-fit=cover).
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        allowsBackForwardNavigationGestures
        allowsInlineMediaPlayback
        allowsLinkPreview={false}
        bounces={false}
        sharedCookiesEnabled
        domStorageEnabled
        javaScriptEnabled
        decelerationRate="normal"
      />

      {!ready && !failed && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#1e3a5f" />
        </View>
      )}

      {failed && (
        <View style={styles.overlay}>
          <Text style={styles.title}>Connexion impossible</Text>
          <Text style={styles.text}>
            Notariact a besoin d'une connexion internet. Vérifiez votre réseau, puis réessayez.
          </Text>
          <Pressable
            onPress={retry}
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Réessayer</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#ffffff' },
  web: { flex: 1, backgroundColor: '#ffffff' },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  title: { fontSize: 20, fontWeight: '600', color: '#0f172a', marginBottom: 8 },
  text: { fontSize: 15, lineHeight: 22, color: '#475569', textAlign: 'center', marginBottom: 24 },
  button: {
    minHeight: 48,
    paddingHorizontal: 28,
    borderRadius: 12,
    backgroundColor: '#1e3a5f',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: { opacity: 0.8 },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
});
