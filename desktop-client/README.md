# LiveChatCCB Clips

Version personnelle non officielle de [LiveChat CCB par Jerezouz](https://github.com/Jerezouz/LiveChatCaCaBox), adaptée depuis [Jeremie-pires/livechat-overlay](https://github.com/Jeremie-pires/livechat-overlay). Voir la [licence](../LICENSE) et le [mode d’emploi](../README.md).

Application Windows compacte pour afficher le livechat en overlay par-dessus un jeu, sans capturer les clics.

## Ce que fait cette version

- petite interface de contrôle
- fenêtre overlay transparente, toujours au-dessus, non cliquable
- choix de l'écran cible
- réglage de volume des médias
- connexion automatique à la salle du serveur Discord au lancement
- persistance des réglages dans `%APPDATA%`
- éditeur d’extraits YouTube avec saisie du début et de la fin en minutes et secondes, durée personnalisable et aperçu privé
- copie de la commande Discord `/msg` ou `/cmsg` avec le lien et la durée
- recherche de mises à jour GitHub au lancement et dans **Accueil**, avec confirmation avant téléchargement et redémarrage

## Démarrage en développement

Sous Windows x64, utilise Node 22.22 et pnpm 9.15.9. Conserve le dossier `src/components/client` à la racine du dépôt. Depuis `desktop-client`, lance les commandes suivantes.

```powershell
pnpm install --frozen-lockfile
pnpm run check
pnpm run dev
```

## Packaging Windows

```bash
npm run dist
```

La commande produit `release/LiveChatCCB-Clips-Setup.exe`, un installateur NSIS non signé pour le compte Windows actuel. Pour obtenir le dossier de l’application sans installateur, utilise `npm run pack`.

Le packaging Windows compile `scripts/ClipsUpdate.cs` avec le compilateur .NET Framework 4 de Windows x64, puis inclut l’utilitaire dans l’application. L’installation utilise le dossier `livechat-ccb-clips` dans les programmes de l’utilisateur. Le nom du paquet Electron reste inchangé pour retrouver le profil existant et ses réglages chiffrés.

### Publication d’une mise à jour

1. Incrémente la version de `desktop-client/package.json`. Par exemple, `1.3.6-clips.7` correspond au tag `clips-1.3.6.7`.
2. Construis l’installateur sous Windows avec `npm run dist`. Teste cette version, puis joins `LiveChatCCB-Clips-Setup.exe` à la version GitHub avant de la publier comme dernière version stable de `ZayroSs117/LiveChatCCB-Clips`.
3. Vérifie que l’API publique de GitHub indique l’état `uploaded`, le nombre d’octets et le champ `digest` au format SHA-256 pour ce fichier. Le client exige les trois informations et l’URL exacte du fichier sur ce dépôt. Il ignore les brouillons, préversions et versions antérieures.

Après confirmation, le client enregistre l’installateur dans un dossier temporaire du profil et vérifie son intégrité. L’utilitaire contrôle le nom du produit et sa version, attend la fermeture de Clips, puis lance la mise à jour NSIS et vérifie la version installée. En cas d’échec, relance l’installateur depuis la page GitHub. L’empreinte fournie par GitHub repose sur la confiance accordée au dépôt et ne constitue pas une signature de l’éditeur.

## Réglages attendus

- `backendUrl` : URL du backend public, par défaut `http://localhost:3000`
- `guildId` : ID du serveur Discord utilisé par le client
- `screenId` : écran choisi pour l’overlay
- `volume` : volume des médias entre 0 et 100

## Remarque

Le serveur local charge la page `/client` et les scripts de réception embarqués. La liaison Socket.IO au serveur public continue de recevoir les messages. L’éditeur utilise une origine HTTP temporaire sur 127.0.0.1 pour le lecteur YouTube. Il ne dispose ni du token ni du relais de messages.

La configuration de Clips est dans `%APPDATA%/livechat-ccb-desktop/settings-clips.json`. En son absence, Clips lit les réglages de la version classique dans `settings.json`. Seul le fichier de Clips est enregistré. Ne distribue aucun des deux fichiers.

Les tests de la chronologie et du lecteur sont dans `src/__tests__/components/youtubeClip.test.ts` et `youtubePlayback.test.ts` à la racine du projet. Après installation des dépendances du projet à la racine et génération du client Prisma, lance `pnpm test`.
