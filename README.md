# Notariact iOS

Coque iOS de Notariact : une app Expo qui affiche https://notariact.com dans une WebView.
Chaque publication du site met l'app à jour, sans recompilation.

- Identifiant : `com.notariact.app`
- Le site reconnaît la coque grâce à l'agent utilisateur `NotariactApp/` et à `window.NotariactNative`
  (voir `src/lib/platform.ts` dans le projet Lovable).
- Les liens externes s'ouvrent hors de l'app.

Compilation et envoi TestFlight : Expo (EAS Build), profil `production`.
