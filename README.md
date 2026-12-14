# LiveChatCCB Clips

Choisis le passage d’une vidéo YouTube à afficher sur l’écran de tes amis. Tu peux regarder l’extrait en privé et ajuster les repères à la seconde avant de valider l’envoi dans Discord.

**[⬇ Installer LiveChatCCB Clips pour Windows 64 bits](https://github.com/ZayroSs117/LiveChatCCB-Clips/releases/latest/download/LiveChatCCB-Clips-Setup.exe)** · [Toutes les versions](https://github.com/ZayroSs117/LiveChatCCB-Clips/releases)

Application non officielle. L’installateur `LiveChatCCB-Clips-Setup.exe` n’est pas signé. Son empreinte SHA-256 figure sur la page de la version.

> **Pour regarder ensemble**, chaque personne qui reçoit les extraits doit lancer Clips. La version classique risque de démarrer la vidéo à zéro. Vous gardez le bot public LiveChatCCB.

## Installer Clips

1. Si LiveChatCCB est ouvert, fais un clic droit sur son icône près de l’horloge Windows, puis choisis **Quitter**.
2. Lance **LiveChatCCB-Clips-Setup.exe**. L’installation concerne ton compte Windows. Tu retrouveras **LiveChatCCB Clips** dans le menu Démarrer et sur le bureau.
3. Vérifie la connexion dans **Paramètres de l’overlay**. Si les champs sont vides, renseigne **Configuration serveur** avec les informations personnelles fournies par `/client`, puis active l’overlay. Garde ton token pour toi.

**Tu utilisais la version portable 1.3.6.6 ou une version antérieure ?** Lance une fois l’installateur depuis le lien ci-dessus. L’ancien bouton de mise à jour ne reconnaît pas le nouvel installateur. Clips reprend tes réglages et conserve ton choix de démarrage avec Windows. Une fois la nouvelle version ouverte, tu peux retirer tes anciens fichiers portables.

Pour désinstaller Clips, ouvre **Paramètres Windows → Applications → Applications installées → LiveChatCCB Clips → Désinstaller**. Tes réglages restent dans ton profil pour une prochaine installation.

Pour un nouveau serveur Discord, un administrateur peut [inviter le bot public](https://www.livechatccb.online/) et choisir le salon avec `/setup`. Chaque membre utilise ensuite son propre `/client`. Cette commande renouvelle le token de la personne qui l’exécute.

### Lancer Clips avec Windows

Dans **Configuration serveur**, coche **Lancer au démarrage de Windows**, puis clique sur **Enregistrer**. Pour le retirer du démarrage, décoche la case et enregistre à nouveau.

**Démarrage minimisé** laisse Clips près de l’horloge. **Connexion automatique au démarrage** connecte l’overlay quand Clips s’ouvre. Ces deux réglages sont indépendants du lancement de Windows.

### Mettre à jour Clips

La version installée consulte la dernière version publique de ce dépôt au lancement. Seules les informations de version sont récupérées à ce stade. Le token Discord reste sur ton PC pendant cette vérification.

- **Plus tard** te laisse poursuivre ta session. Pour retrouver la proposition, ouvre **Accueil → Voir la mise à jour**.
- **Mettre à jour et redémarrer** télécharge l’installateur, vérifie sa taille et son empreinte SHA-256, puis installe la nouvelle version et relance Clips. L’overlay s’interrompt brièvement.
- **Accueil → Vérifier les mises à jour** permet de relancer la recherche à tout moment.

### Si des bordures apparaissent ou si le jeu passe au noir

Depuis la version **1.3.6.8**, Clips applique automatiquement le réglage `--disable-gpu-compositing` sous Windows. Tu peux lancer Clips depuis le menu Démarrer, sans commande PowerShell ni raccourci spécial. La carte graphique reste disponible pour le décodage vidéo.

1. Essaie plusieurs messages. Dans **Paramètres de l’overlay**, clique sur **Paysage** pour essayer une image locale. Clique une deuxième fois pour arrêter le test.
2. Si le problème persiste, dans **Configuration serveur**, coche **Mode de compatibilité graphique** et clique sur **Enregistrer**.
3. Fais un clic droit sur l’icône de Clips près de l’horloge, choisis **Quitter**, puis relance Clips. Refais le test **Paysage**.

Ce mode désactive l’accélération graphique pour Clips uniquement. Il peut augmenter l’utilisation du processeur. Pour revenir au rendu habituel, décoche la case, enregistre et relance Clips.

## Préparer puis envoyer un extrait

1. Dans **Paramètres de l’overlay**, clique sur **Créer un extrait YouTube** et colle un lien. Les liens courts, les Shorts et les liens déjà horodatés sont acceptés.
2. Saisis les **minutes** et les **secondes** de départ dans **Début**. Indique ensuite la **Durée** en secondes ou saisis directement la **Fin**. Par exemple, avec un départ à **12 min 34 s** et une durée de **7 s**, la fin se règle sur **12 min 41 s**.
3. Clique sur **Lire l’extrait** pour vérifier le résultat. Tu peux le rejouer ou modifier la sélection autant de fois que tu veux.
4. Clique sur **Copier /msg** pour l’envoi normal ou **Copier /cmsg** pour l’envoi discret. La commande contient déjà le lien et la durée.
5. Fais **Ctrl+V** dans le salon du bot. Si Discord propose deux commandes `/msg`, choisis celle de **LiveChat** avec **Tab** ou en cliquant dessus. Vérifie que **lien** et **temps** sont remplis, puis appuie sur **Entrée**.

Si la commande reste en texte brut, efface-la avant l’envoi. Sélectionne la commande de LiveChat dans Discord, puis utilise **Lien seul** et **Temps** pour copier séparément les deux valeurs.

### Régler le passage au clavier

- Clique dans les minutes et tape `12:34` pour remplir les deux cases. Tu peux aussi coller `1:02:03` pour aller à **62 min 03 s**.
- Appuie sur **Entrée** dans une case de début ou de fin pour aller à cet endroit dans la vidéo. Les flèches **↑** et **↓** ajustent la valeur de la case.
- Modifier le début au clavier conserve la durée. Modifier la fin recalcule la durée. Les raccourcis **3 s**, **5 s**, **10 s**, **15 s** et **30 s** partent du début choisi.
- Pendant la lecture, **Début ici** et **Fin ici** utilisent la position du lecteur. Les repères jaunes restent disponibles pour affiner la sélection à la souris.

| Début | Fin | Valeur de `temps` dans Discord |
|---|---|---|
| 01:12 | 01:27 | `15` |
| 03:40 | 03:45 | `5` |

![Éditeur YouTube avec saisie des minutes, des secondes et de la durée, aperçu et commandes Discord](docs/apercu-clips.png)

## À savoir

- L’aperçu reste privé. Seule la validation dans Discord envoie la commande au bot public.
- La durée par défaut s’applique si tu omets `temps`. La limite définie par les administrateurs peut raccourcir un passage. La commande `/stop` interrompt la lecture.
- Le [lecteur YouTube](https://developers.google.com/youtube/player_parameters#start) peut démarrer près de l’image clé la plus proche. Les directs en cours et les vidéos qui refusent la lecture intégrée ne conviennent pas aux découpages précis.
- Si YouTube affiche une erreur 5, tu peux encore modifier et copier tes temps. Clique sur **Charger** pour réessayer avec le même passage. La lecture peut aussi échouer dans l’overlay.
- Dans OBS, utilise l’adresse locale affichée dans Clips. Pour revenir à la version classique, quitte Clips et relance ton raccourci habituel.
- La mise à jour concerne uniquement Clips. L’application classique et son raccourci restent intacts.

## Code et crédits

- [Compiler le client Windows](desktop-client/README.md)
- [Commandes et guide d’auto-hébergement du projet d’origine](https://github.com/Jeremie-pires/livechat-overlay/blob/4fd25dc50e7361a4979df2f10a32b68469058154/README.md)

Adaptation par [ZayroSs117](https://github.com/ZayroSs117) de [Jeremie-pires/livechat-overlay](https://github.com/Jeremie-pires/livechat-overlay), révision `4fd25dc`. Projet original **[LiveChat CCB par Jerezouz](https://github.com/Jerezouz/LiveChatCaCaBox)**, basé sur le travail de [Quentin Laffont](https://github.com/qlaffont/LiveChatCaCaBox). Les auteurs du projet d’origine restent responsables du bot public.

La [licence d’origine](LICENSE) réserve ce projet à un usage personnel et non commercial. Conserve les crédits et la même licence en cas de redistribution.
