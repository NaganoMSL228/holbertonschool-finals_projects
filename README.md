# Plateforme Emploi & Rendez-vous

Application full stack avec :
- **Frontend** : HTML/CSS/JS
- **Backend** : Node.js + Express
- **Base de données** :
  - V1/V2: NeDB (persistée sur disque)
  - V3: PostgreSQL

## Organisation du projet

| Partie | Emplacement | Rôle |
|---|---|---|
| Backend | `backend/src/server.js` | Serveur Express, routes API et logique métier |
| Frontend | `frontend/` | Interface utilisateur (pages, styles, scripts) |
| Base SQL | PostgreSQL via `config/docker-compose.yml` | Base de données V3 |
| Base locale | `database/local/` | Fichiers NeDB V1/V2 |
| Config | `config/` | Variables d'environnement et compose |
| Uploads | `uploads/` | CV et documents utilisateurs |
| Docs | `docs/` | Guides, résumés, spécifications |

### Détail rapide

- Le frontend principal est dans `frontend/pages/v4.html`, `frontend/styles/v4.css`, `frontend/scripts/v4.js`.
- Le backend est dans `backend/src/server.js`.
- PostgreSQL se configure avec `config/docker-compose.yml` et les variables `.env`.
- Les scripts de maintenance sont dans `backend/utils/`.

## Installation

```bash
npm install
```

Puis crée ton fichier d'environnement local :

```bash
cp config/.env.example config/.env
```

## Lancement

### 1) Démarrer PostgreSQL (optionnel pour V3)

```bash
docker compose -f config/docker-compose.yml up -d
```

### 2) Démarrer l'application

```bash
npm start
```

Puis ouvre [http://localhost:3000](http://localhost:3000)

## Fonctionnalités

- Rechercher du travail (poste, ville, type de contrat)
- Créer un rendez-vous manuellement
- Réserver un créneau disponible
- Noter et mettre à jour le statut des rendez-vous
- Version moderne V2 avec authentification
- Version V3 pro avec base SQL, upload CV, filtres avancés et calendrier

## Versions

- Version classique: [http://localhost:3000](http://localhost:3000)
- Version moderne V2: [http://localhost:3000/v2.html](http://localhost:3000/v2.html)
- Version pro V3: [http://localhost:3000/v3.html](http://localhost:3000/v3.html)
