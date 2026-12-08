# ecom-ms-project — Plateforme E-Commerce Microservices

Application e-commerce avec frontend Angular et six services Spring Cloud pour gérer les clients, les produits et la facturation.

## Déploiement Docker sur une VM OCI

Depuis la racine du dépôt sur une VM équipée de Docker Engine et de Docker Compose v2, lancez les sept conteneurs.

```sh
docker compose up -d --build
docker compose ps
```

Attendez que les sept conteneurs soient `healthy`, puis ouvrez `http://<IP_PUBLIQUE_VM>:8080/`. Autorisez le TCP entrant sur `8080` pour les visiteurs de la démo dans les règles réseau OCI et le pare-feu de la VM. Le Compose publie uniquement le port HTTP du frontend. Pour choisir un autre port, utilisez par exemple `FRONTEND_PORT=8090 docker compose up -d --build`.

Nginx retire le préfixe `/api` et transmet les appels à `gateway-service:8888`. Les services Spring communiquent sur le réseau Compose par leurs noms de service. Config Server lit le dossier `config-repo/` en mode `native`. Billing utilise Customer et Inventory pour vérifier les références et le stock. [Réseau Docker Compose](https://docs.docker.com/reference/compose-file/services/), [mode natif de Spring Cloud Config](https://docs.spring.io/spring-cloud-config/reference/server/environment-repository/file-system-backend.html)

### Logs et arrêt

```sh
docker compose logs --tail=100
docker compose logs -f frontend gateway-service billing-service
docker compose down
```

Quittez le suivi des logs avec `Ctrl+C` avant d’exécuter la commande d’arrêt.

`docker compose down` conserve les volumes nommés `customer-data`, `inventory-data` et `billing-data`. Relancez le projet depuis la même configuration Compose pour retrouver les bases H2 sur disque. Hibernate met à jour le schéma et chaque service métier charge ses exemples uniquement quand sa table principale est vide. [Comportement de docker compose down](https://docs.docker.com/reference/cli/docker/compose/down/)

### Vérifier la facture et la persistance

Dans le frontend, ouvrez **Factures**, saisissez `1` et cliquez sur **Rechercher**. Sur une stack neuve, la facture de démonstration doit afficher son client et ses produits. Créez ensuite un client dans l’onglet **Clients**, puis recréez le conteneur correspondant.

```sh
docker compose up -d --force-recreate --no-deps customer-service
docker compose ps customer-service
```

Attendez le statut `healthy`. Rechargez **Clients** dans le navigateur et vérifiez que le client créé est toujours présent.

### Tests effectués

- `docker compose config --quiet` et `docker compose up -d --build` exécutés sur Docker Desktop en mode Linux. La commande a construit les sept images depuis les Dockerfiles du dépôt et lancé la stack depuis un état sans conteneur.
- Sur la stack standard, les sept conteneurs étaient `healthy`, seul le frontend publiait un port et chaque service métier écrivait son fichier H2 sur son volume. Chromium a ouvert la facture n° 1 via Nginx et la Gateway. Le client créé depuis l’interface a conservé son identifiant après `docker compose up -d --force-recreate --no-deps customer-service`, sans duplication des données initiales.
- L’arrêt d’une instance de validation isolée avec `docker compose down` a conservé ses trois volumes nommés. Le déploiement sur une VM OCI reste à vérifier.

---

## Architecture

| Service | Module | Port | Base de données | Rôle |
| :--- | :--- | :---: | :--- | :--- |
| Config Service | `Config-service` | `9999` | — | Serveur de configuration centralisé |
| Discovery Service | `discovery-service` | `8761` | — | Annuaire de services (Eureka) |
| Gateway Service | `gateway-service` | `8888` | — | Passerelle API (Spring Cloud Gateway WebFlux) |
| Customer Service | `customer-service` | `8082` | H2 (`customers-db`) | Gestion des clients |
| Inventory Service | `inventory-service` | `8083` | H2 (`products-db`) | Gestion du catalogue produits |
| Billing Service | `billing-service` | `8084` | H2 (`bills-db`) | Gestion des factures via OpenFeign |

**Dépôt de configuration externe :** https://github.com/AyoubSamy/config-ecom-app

**Stack technique :** Java 21, Spring Boot 4.2.0, Spring Cloud 2026.0.0-SNAPSHOT, Spring Data JPA, Spring Data REST, H2, Netflix Eureka, Spring Cloud Gateway, OpenFeign, Spring Cloud Config, Actuator, Lombok, Maven.

---

## Services et fonctionnalités

### `customer-service` (port `8082`)

- Entité `Customer` (`id`, `name`, `email`).
- Exposition REST via `@RepositoryRestResource` (`CustomerRepository`) et exposition des identifiants via `RestRepositoryConfig`.
- Jeu de données initial chargé au démarrage (`Mohamed`, `Imane`, `Yassine`).

### `inventory-service` (port `8083`)

- Entité `Product` (`id` UUID, `name`, `price`, `quantity`).
- Exposition REST (`ProductRepository`) avec identifiants exposés dans `RestRepositoryConfig`.
- Jeu de données initial chargé au démarrage (`Computer`, `Printer`, `Smart Phone`).
- Endpoints de supervision disponibles via Spring Boot Actuator (`/actuator/beans`).

![Actuator Beans — inventory-service](<screens/Capture d'écran 2026-11-21 164202.png>)

### `gateway-service` (port `8888`)

Point d'entrée unique basé sur Spring Cloud Gateway (WebFlux) avec découverte activée :

```properties
spring.application.name=gateway-service
server.port=8888
spring.cloud.config.enabled=false
spring.cloud.discovery.enabled=true
```

#### Routage statique

Routes déclarées dans `gateway-service/src/main/resources/application.yml` :

```yaml
spring:
  cloud:
    gateway:
      server:
        webflux:
          routes:
            - id: r1
              uri: lb://CUSTOMER-SERVICE
              predicates:
                - Path=/customers/**
              filters:
                - PrefixPath=/api
            - id: r2
              uri: lb://INVENTORY-SERVICE
              predicates:
                - Path=/products/**
              filters:
                - PrefixPath=/api
            - id: billing-api
              uri: lb://BILLING-SERVICE
              predicates:
                - Path=/BILLING-SERVICE/bills,/BILLING-SERVICE/bills/**
              filters:
                - StripPrefix=1
```

`GET http://localhost:8888/customers` :

![Route statique /customers](<screens/Capture d'écran 2026-11-21 172238.png>)

`GET http://localhost:8888/products` :

![Route statique /products](<screens/Capture d'écran 2026-11-21 172305.png>)

### `discovery-service` (port `8761`)

Annuaire Netflix Eureka (`@EnableEurekaServer`) configuré en mode serveur autonome (`eureka.client.fetch-registry=false`, `eureka.client.register-with-eureka=false`).

Tableau de bord Eureka (`http://localhost:8761`) avec les services enregistrés en statut `UP` :

![Dashboard Eureka](<screens/Capture d'écran 2026-11-21 173843.png>)

#### Routage dynamique via la Gateway

Résolution automatique des routes à partir de l'annuaire Eureka dans `GatewayServiceApplication` :

```java
@Bean
DiscoveryClientRouteDefinitionLocator locator(
        ReactiveDiscoveryClient rdc, DiscoveryLocatorProperties dlp) {
    return new DiscoveryClientRouteDefinitionLocator(rdc, dlp);
}
```

`GET http://localhost:8888/CUSTOMER-SERVICE/api/customers` :

![Routage dynamique CUSTOMER-SERVICE](<screens/Capture d'écran 2026-11-21 175249.png>)

`GET http://localhost:8888/INVENTORY-SERVICE/api/products` :

![Routage dynamique INVENTORY-SERVICE](<screens/Capture d'écran 2026-11-21 175309.png>)

### `billing-service` (port `8084`)

Service de facturation communiquant avec `customer-service` et `inventory-service` via **OpenFeign** (`@EnableFeignClients`) :

- Entités `Bill` (`@Transient Customer`) et `ProductItem` (`@Transient Product`, `@JsonProperty(access = WRITE_ONLY)` sur `bill`).
- Clients déclaratifs `CustomerRestClient` (`customer-service`) et `ProductRestClient` (`inventory-service`).
- Endpoint `GET /bills/{id}` (`BillRestController`) retournant la facture agrégée avec le client et les produits associés.
- Endpoint `POST /bills` pour la création et `POST /bills/{id}/payments` pour enregistrer un paiement de démonstration.

`GET http://localhost:8888/BILLING-SERVICE/bills/1` :

![Facture agrégée via Billing-Service](<screens/Capture d'écran 2026-12-05 100326.png>)

### `Config-service` (port `9999`)

Serveur Spring Cloud Config (`@EnableConfigServer`) centralisant la configuration des microservices par environnement (`default`, `dev`, `prod`) :

```properties
spring.application.name=Config-service
server.port=9999
spring.cloud.config.server.git.uri=https://github.com/AyoubSamy/config-ecom-app.git
```

- Import côté clients via `spring.config.import=optional:configserver:http://localhost:9999`.
- Rafraîchissement à chaud (`@RefreshScope`) et endpoints de diagnostic (`/testConfig`, `/testConfig2`) dans `customer-service`.

Profil `dev` (`GET http://localhost:9999/customer-service/dev`) :

![Profil dev customer-service](<screens/Capture d'écran 2026-12-05 073159.png>)

Profil `prod` (`GET http://localhost:9999/customer-service/prod`) :

![Profil prod customer-service](<screens/Capture d'écran 2026-12-05 073210.png>)

Configuration chargée depuis le dépôt GitHub (`GET http://localhost:9999/customer-service/default`) :

![Configuration distante GitHub](<screens/Capture d'écran 2026-12-05 095251.png>)

### Client Front-End (Angular)

Le frontend dans `frontend/` permet de créer des clients, des produits et des factures, de consulter une facture et d’enregistrer un paiement de démonstration. Voir le [README du frontend](frontend/README.md) pour le lancement d’Angular seul.

---

## Démarrage manuel sans Docker

Lancer les services dans l'ordre suivant :

1. `Config-service` (`9999`)
2. `discovery-service` (`8761`)
3. `customer-service` (`8082`) et `inventory-service` (`8083`)
4. `billing-service` (`8084`)
5. `gateway-service` (`8888`)
