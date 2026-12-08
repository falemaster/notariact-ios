import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
} from 'react-native-webview/lib/WebViewTypes';

// Le type par défaut du composant (WebView<undefined>) réduit ses props à never.
type Shell = WebView<{}>;

// La coque affiche le site publié : chaque publication met l'app à jour.
const HOME_URL = 'https://notariact.com/';
const APP_HOSTS = ['notariact.com', 'www.notariact.com'];

// Signal lu par le site (src/lib/platform.ts) pour activer la navigation mobile.
const USER_AGENT_TAG = 'NotariactApp/1.0 (ios)';

const NATIVE_FLAG = `
  window.NotariactNative = { platform: 'ios', shell: 'expo', version: '1.0.0' };
  true;
`;

function hostOf(url: string): string | null {
  const match = /^https?:\/\/([^/?#:]+)/i.exec(url);
  return match ? match[1].toLowerCase() : null;
}

export default function App() {
  const webRef = useRef<Shell>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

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
        onLoadEnd={() => setReady(true)}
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
