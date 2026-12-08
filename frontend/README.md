# Frontend e-commerce

Application Angular en français. Créez un client dans **Clients**, puis un produit dans **Produits**. Dans **Factures**, cliquez sur **Nouvelle facture**, choisissez le client, ajoutez les produits et indiquez leurs quantités. Une fois la facture créée, son identifiant et le bouton **Payer (démo)** s’affichent. Vous pouvez aussi rechercher une facture existante par son identifiant.

## Contrat avec la Gateway

| Onglet | Requête GET du navigateur | Chemin reçu par la Gateway | Données affichées |
| --- | --- | --- | --- |
| Clients | `/api/customers` | `/customers` | `_embedded.customers[]` → `name`, `email` |
| Produits | `/api/products` | `/products` | `_embedded.products[]` → `name`, `price`, `quantity` |
| Factures | `/api/BILLING-SERVICE/bills/1` | `/BILLING-SERVICE/bills/1` | `customer.name`, `customer.email`, `productItems[].product.name`, `productItems[].quantity`, `productItems[].unitPrice` |

Les deux listes utilisent les métadonnées HAL `page` pour naviguer entre les pages. Pour les factures, la quantité et le prix unitaire proviennent de la ligne de facture. Les prix sont formatés en français, sans symbole monétaire, puisque l’API ne fournit aucune devise.

| Action | Requête du navigateur | Service |
| --- | --- | --- |
| Créer un client | `POST /api/customers` avec `name`, `email` | Customer |
| Créer un produit | `POST /api/products` avec `name`, `price`, `quantity` | Inventory génère l’identifiant |
| Créer une facture | `POST /api/BILLING-SERVICE/bills` avec `customerId` et `items[]` contenant `productId` et `quantity` | Billing appelle Customer et Inventory via OpenFeign |
| Payer une facture | `POST /api/BILLING-SERVICE/bills/{id}/payments` | Billing enregistre une date de paiement de démonstration |

Billing vérifie que le client et les produits existent, compare les quantités demandées au stock disponible et enregistre les prix renvoyés par Inventory. Cette vérification laisse le stock disponible inchangé. L’action de paiement enregistre la date du premier appel réussi et la conserve lors des appels suivants. Elle sert uniquement à la démonstration. Avec les bases H2 en mémoire, les modifications durent jusqu’au redémarrage des services.

### Configuration Spring à vérifier avant la démo

- Les routes statiques `r1` et `r2` définissent chacune le filtre `PrefixPath=/api`. La Gateway reçoit `/customers` et `/products`, puis transmet `/api/customers` et `/api/products` aux services. Si OCI fournit ses propres routes, conservez ce filtre et le préfixe Spring Data REST côté services pour les appels Feign de Billing. [Documentation Spring Cloud Gateway](https://docs.spring.io/spring-cloud-gateway/reference/spring-cloud-gateway-server-webflux/gatewayfilter-factories/prefixpath-factory.html)

  ```yaml
  filters:
    - PrefixPath=/api
  ```

- La route `billing-api` retire le segment `BILLING-SERVICE` et résout Billing via Eureka. Le contrôleur reçoit par exemple `/bills/1`. Démarrez Billing après l’enregistrement de Customer et d’Inventory dans Eureka pour charger les factures initiales. Une facture absente renvoie un HTTP 404.

## Développement local

Avec Node.js 22 (22.12 ou ultérieur) ou 24 et les services Spring démarrés derrière la Gateway sur le port 8888, depuis la racine du dépôt. [Compatibilité Angular 21](https://v21.angular.dev/reference/versions)

```sh
cd frontend
npm ci
npm start
```

Ouvrez [http://localhost:4200](http://localhost:4200). Le proxy Angular retire `/api` et transmet les requêtes à `http://localhost:8888`. Pour compiler les fichiers de production, lancez `npm run build`. Ils sont générés dans `dist/ecom-frontend/browser/`.

## Déploiement Docker sur OCI

Le [Compose à la racine](../README.md#déploiement-docker-sur-une-vm-oci) lance la stack complète avec des volumes H2 persistants. Pour construire seulement le frontend, exécutez les commandes suivantes depuis `frontend/`, sur l’hôte Docker de la Gateway. Dans cet exemple, le réseau Docker existant s’appelle `ecom-net` et la Gateway est joignable sur ce réseau à l’adresse `gateway-service:8888`. Remplacez ces valeurs par le nom du réseau et l’adresse interne de votre déploiement.

```sh
docker build -t ecom-frontend:1.0.0 .
docker run -d --name ecom-frontend --network ecom-net -p 8080:80 -e GATEWAY_ADDRESS=gateway-service:8888 ecom-frontend:1.0.0
```

`GATEWAY_ADDRESS` accepte un hôte et un port, sans schéma ni chemin. Nginx lit cette variable au démarrage et retire `/api` avant de transmettre les requêtes. Ouvrez le frontend sur le port publié `8080` ou via son URL publique OCI. La même image fonctionne dans les deux environnements. Le navigateur appelle l’origine du frontend.

## Vérification après intégration

Pour le conteneur accessible sur le port 8080, vérifiez les trois réponses via Nginx et la Gateway. Adaptez l’origine à votre déploiement et l’identifiant à vos données.

```sh
curl -fsS http://localhost:8080/api/customers
curl -fsS http://localhost:8080/api/products
curl -fsS http://localhost:8080/api/BILLING-SERVICE/bills/1
```

Dans le navigateur, vérifiez que **Factures** est sélectionné à l’ouverture. Créez un client et un produit avec un stock positif. Ouvrez **Nouvelle facture**, choisissez ces éléments et créez la facture. Vérifiez le prix et le total, puis cliquez sur **Payer (démo)**. Recherchez à nouveau la facture par son identifiant et vérifiez le statut **Payée**.

### Vérifications effectuées à la livraison

- Build Angular de production réussi avec `npm run build`.
- Les cinq JAR Spring ont été construits, puis démarrés localement avec Eureka et des bases H2 en mémoire. Le test Chromium à 360 px a créé un client, un produit et la facture n° 4 via la Gateway. Il a vérifié le refus d’une quantité supérieure au stock, le refus d’un client inconnu, le paiement et la conservation du statut après rechargement. Un deuxième appel de paiement a retourné la date du premier paiement.
- L’image Angular/Nginx a été construite et le passage des appels vers la Gateway a été vérifié dans Docker. Le déploiement sur OCI reste à vérifier.
