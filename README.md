# FoniSugu · PhonePOS

Application de caisse pour une boutique de téléphones (un appareil = un IMEI) et d'accessoires (quantités). **Version initiale de développement**. Cahier des charges 2026 : PhonePOS.

## Démarrage local sous Windows avec Docker Desktop

```powershell
git clone https://github.com/hamapixel/phonepos.git
cd phonepos
Copy-Item .env.example .env
notepad .env
docker compose up -d --build
docker compose exec backend python manage.py createsuperuser
```

**Avant de démarrer :** modifier `POSTGRES_PASSWORD` et `DJANGO_SECRET_KEY` dans `.env`. La base de données Docker est persistée dans `phonepos_pgdata`.

- Interface : http://localhost:8070
- API / santé : http://localhost:8070/api/health/
- Administration Django : http://localhost:8071/admin/
- Connexion à la caisse : utiliser le compte créé avec `createsuperuser`.

Pour créer un vendeur, ouvrir l'admin Django, créer un utilisateur actif, puis un `UserProfile` avec rôle `seller` associé à cet utilisateur. Pour voir les logs : `docker compose logs -f backend frontend`. Pour arrêter : `docker compose down` (ne **pas** ajouter `-v` si vous souhaitez garder les données).

## Fonctionnalités livrées dans cette première base

- Connexion par token, rôles propriétaire/vendeur et autorisations côté API.
- Boutique et logo configurables, mode clair/sombre/automatique, écran POS responsive.
- Produits téléphones + accessoires ; unités téléphones uniques par IMEI 15 chiffres (Luhn, anti-doublons croisés IMEI1/IMEI2).
- Inspection des téléphones d'occasion ou reconditionnés obligatoire avant vente (batterie, écran, notes, inspecteur).
- Scanner caméra/webcam avec `@zxing/browser`, douchette clavier et saisie manuelle.
- Panier multi-articles, quantités accessoires, remises, client, encaissement comptant/partiel/crédit.
- Stock modifié par vente atomique, verrouillages/contrôles, clé d'idempotence pour éviter une répétition d'encaissement.
- Paiements complémentaires sur une facture donnée, reliquats individuels et total par client.
- Facture imprimable au format A5 avec IMEI, montant payé/reliquat et logo boutique.
- Vue propriétaire du chiffre d'affaires, encaissements du jour et créances.
- Traçabilité des ajustements d'accessoires et des sorties par ventes.

## Ce qui reste à faire avant une commercialisation

La **PWA offline-first** (IndexedDB, file d'opérations persistante, synchronisation, conflit multi-postes, facture provisoire) n'est **pas encore implémentée** : ne pas encaisser hors connexion avec cette version. Les achats/fournisseurs, import Excel/CSV, devis/proformas, retours/annulations contrôlées, garanties/réparations, rapports PDF/Excel, sauvegardes automatisées, 2FA, activation des postes, tests de sécurité complets et support multi-entreprises sont également à livrer. Le manifest PWA seul ne constitue pas un mode hors ligne.

**Important :** le navigateur ne garantit pas qu'une vente soit validée simplement parce qu'il détecte le réseau. La validation officielle nécessite la réponse du serveur. En cas d'échec réseau après une validation incertaine, ne changez pas le panier : la même clé d'idempotence est réutilisée lors d'une nouvelle tentative. Ne pas exposer le serveur de développement Django (`runserver`) sur Internet : pour la production, utiliser un serveur WSGI, HTTPS, stockage médias sécurisé, sauvegardes et variables secrètes correctement configurées.

## Tests backend

```powershell
docker compose exec backend python manage.py test pos.tests
# Vérifier les migrations
# docker compose exec backend python manage.py makemigrations --check --dry-run
```

## Mise à jour du code local après fusion dans `main`

```powershell
cd "$HOME\Desktop\phonepos"
git switch main
git pull --ff-only origin main
docker compose up -d --build
docker compose exec backend python manage.py migrate
```

Un dépôt déjà cloné doit être mis à jour avec `git pull`, sans le re-cloner. Ne pas supprimer les volumes PostgreSQL lors d'une mise à jour.