# PhonePOS P04 — Tests hors connexion (étape 1)

Cette étape ne remplace pas encore toutes les fonctions serveur par des opérations hors ligne. **Une vente locale est provisoire** jusqu'à son acceptation par l'API : aucune facture définitive n'est créée dans le navigateur.

## Mettre à jour sans toucher à la base

```powershell
git fetch origin
git switch feature/p04-offline-sync
git pull --ff-only origin feature/p04-offline-sync
docker compose up -d --build
```

## Vérifier IndexedDB et les ventes locales

1. Connectez-vous en ligne ; ouvrez la **Caisse POS** pour mettre en cache le catalogue. Le navigateur doit autoriser IndexedDB.
2. Utilisez une référence **Téléphone** avec un IMEI disponible et une inspection validée (si occasion), ou un accessoire avec du stock.
3. Dans Chrome DevTools → Réseau → **Offline**, simulez une coupure de l'API. La page doit rester ouverte ; le cache local doit permettre la recherche.
4. Sélectionnez **Espèces** (autres modes indisponibles hors ligne), indiquez un client existant pour une vente partielle, puis validez.
5. Vérifiez le justificatif **PROVISOIRE** et la page **Synchronisation** ; la vente doit y être « En attente » et l'IMEI ne doit plus être sélectionnable sur le même poste.
6. Actualisez la page pendant la coupure : les ventes dans IndexedDB restent conservées. La reconnexion locale au compte dépend d'une session déjà ouverte dans ce navigateur.
7. Revenez en ligne et cliquez sur **Synchroniser maintenant**. La vente acceptée disparaît de la file et apparaît dans **Factures & ventes** avec numéro définitif.
8. Dans deux navigateurs ou deux appareils ayant chargé le même catalogue avant la coupure, vendez *le même IMEI* hors connexion. Lors du retour en ligne, **une seule** opération peut être acceptée ; l'autre doit passer en « Conflit ».
9. Vérifiez le cas d'une modification du prix serveur : la vente locale doit être rejetée, sans stock décrémenté, afin d'éviter un reliquat inventé.
10. Pour un conflit, corrigez la situation commerciale (remboursement ou remplacement) **avant** de cliquer sur « Marquer traité ».

## Tester l'installation PWA et le cache de l'interface

Le service worker précache **les fichiers de production**, pas forcément les ressources générées par le serveur Vite de développement. Pour tester une PWA installable sur localhost :

```powershell
docker compose -f docker-compose.yml -f docker-compose.pwa.yml up -d --build --force-recreate --renew-anon-volumes frontend
```

Ce démarrage réinstalle les dépendances du frontend pour éviter un ancien volume `node_modules` dépourvu de `vite-plugin-pwa`. Il ne supprime pas la base PostgreSQL.

Vérifiez avec `docker compose -f docker-compose.yml -f docker-compose.pwa.yml logs --tail 40 frontend` que le build PWA se termine puis que `vite preview` écoute sur le port 5173.

Ouvrez http://localhost:8070 avec Internet et chargez les fichiers une première fois ; installez l'app si proposée par le navigateur. Une fois les fichiers mis en cache, le service worker peut afficher l'interface sans réseau. Le backend reste responsable de la validation définitive. Sur un smartphone, **HTTPS** est requis (localhost sur le PC ne donne pas HTTPS au téléphone).

Pour revenir au serveur de développement habituel :

```powershell
docker compose up -d --force-recreate frontend
```

Ne lancez **jamais** `docker compose down -v` pour ce test : cela supprimerait les volumes PostgreSQL.

## Limites de cette étape

- Les ventes hors ligne utilisent des données de stock et de prix mises en cache. En cas de conflit entre deux postes, le serveur refuse l'opération tardive ; une compensation commerciale reste à faire manuellement.
- Les encaissements hors ligne se limitent aux **espèces** (déclaration locale). Les versements sur anciennes factures, import fournisseurs, SAV et modifications de stock exigent encore le serveur.
- La session hors ligne nécessite un compte authentifié auparavant, dans une session de navigateur conservée. Il manque encore un déverrouillage dédié pour les postes autorisés après fermeture complète.
- Les copies de données du navigateur ne sont pas des sauvegardes. Ne supprimez pas les données du site avant de synchroniser et sauvegarder le serveur.
- Cette phase demande un **test réel avec deux appareils** avant commercialisation.
