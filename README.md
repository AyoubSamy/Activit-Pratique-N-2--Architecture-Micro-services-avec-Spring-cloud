# ecom-ms-project — Plateforme E-Commerce Microservices

Application back-end basée sur une architecture microservices (Spring Boot / Spring Cloud) pour la gestion des clients, des produits et de la facturation.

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
                - Path= /customers/**
            - id: r2
              uri: lb://INVENTORY-SERVICE
              predicates:
                - Path= /products/**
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

`GET http://localhost:8888/CUSTOMER-SERVICE/customers` :

![Routage dynamique CUSTOMER-SERVICE](<screens/Capture d'écran 2026-11-21 175249.png>)

`GET http://localhost:8888/INVENTORY-SERVICE/products` :

![Routage dynamique INVENTORY-SERVICE](<screens/Capture d'écran 2026-11-21 175309.png>)

### `billing-service` (port `8084`)

Service de facturation communiquant avec `customer-service` et `inventory-service` via **OpenFeign** (`@EnableFeignClients`) :

- Entités `Bill` (`@Transient Customer`) et `ProductItem` (`@Transient Product`, `@JsonProperty(access = WRITE_ONLY)` sur `bill`).
- Clients déclaratifs `CustomerRestClient` (`customer-service`) et `ProductRestClient` (`inventory-service`).
- Endpoint `GET /bills/{id}` (`BillRestController`) retournant la facture agrégée avec le client et les produits associés.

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

Non inclus dans ce dépôt. L'ensemble des APIs back-end est exposé derrière la passerelle `http://localhost:8888` pour intégration avec un client Angular.

---

## Démarrage

Lancer les services dans l'ordre suivant :

1. `Config-service` (`9999`)
2. `discovery-service` (`8761`)
3. `customer-service` (`8082`) et `inventory-service` (`8083`)
4. `billing-service` (`8084`)
5. `gateway-service` (`8888`)
