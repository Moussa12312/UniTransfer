# CAHIER DES CHARGES FONCTIONNEL ET TECHNIQUE
## Plateforme internationale de transferts d’argent — UniTransfer
**Version :** 2.0 — Mise à jour de l’ergonomie de l’espace propriétaire  
**Date :** 11 décembre 2026 — Révision UX propriétaire  
**Statut :** Base de référence pour conception, maquettage et développement

---

## 1. Objet du document

Le présent cahier des charges décrit les exigences fonctionnelles, métier, techniques, ergonomiques et de sécurité d’une plateforme de gestion de transferts d’argent internationaux opérant dans plusieurs pays. Il rassemble les décisions prises pendant la conception, les parcours utilisateurs, les règles de gestion des transferts et des liquidités, les pages des espaces propriétaire et opérateur, ainsi que les critères de contrôle attendus.

Le produit doit être conçu comme une plateforme configurable : les pays, devises, corridors de transfert, moyens de paiement, agences, opérateurs, commissions et règles opérationnelles doivent pouvoir être administrés sans intervention systématique d’un développeur.

**Convention de lecture :**
- **Décision validée** : règle explicitement acceptée pendant les échanges.
- **Exigence à implémenter** : comportement attendu pour rendre le système cohérent, sûr et exploitable.
- **À arbitrer avant mise en production** : point qui dépendra des pays, des partenaires, du modèle commercial ou des obligations réglementaires. Il est identifié plutôt que présenté comme déjà décidé.

## 2. Vision et objectifs

### 2.1 Vision
Mettre à disposition un système centralisé permettant au propriétaire de superviser un réseau d’opérateurs situés dans plusieurs pays, tandis que chaque opérateur réalise localement les opérations de transfert, de retrait, de paiement et de gestion de ses liquidités.

La plateforme doit fonctionner pour des corridors internationaux variés. Les exemples de pays, devises et fournisseurs cités dans ce document sont illustratifs et ne limitent pas le périmètre géographique.

### 2.2 Objectifs principaux
1. Enregistrer et suivre les transferts internationaux de bout en bout.
2. Permettre le paiement au bénéficiaire dans le pays de destination.
3. Sécuriser les retraits et empêcher tout double paiement.
4. Donner au propriétaire une visibilité globale sur les transferts, opérateurs, agences, liquidités, commissions et résultats.
5. Permettre aux opérateurs de gérer leurs opérations quotidiennes avec une interface simple, rapide et adaptée au mobile.
6. Gérer les soldes séparément par pays, agence, opérateur, devise et moyen de paiement.
7. Permettre les approvisionnements et transferts de liquidités entre opérateurs d’un même pays.
8. Configurer les moyens de paiement et les règles pays par pays sans modifier le code.
9. Conserver un historique fiable et auditable de toutes les opérations sensibles.
10. Automatiser les notifications et les reçus, selon les paramètres activés.

### 2.3 Principes directeurs
- Simplicité opérationnelle pour l’opérateur.
- Supervision centralisée par le propriétaire.
- Aucune confusion entre transfert créé, fonds disponibles, ticket validé et argent effectivement payé.
- Aucune modification silencieuse d’une opération financière.
- Aucun changement automatique du moyen de paiement convenu.
- Traçabilité de chaque mouvement de fonds.
- Configuration dynamique et séparation stricte des comptes de liquidité.

## 3. Périmètre fonctionnel

### 3.1 Inclus dans la première version
- Espace propriétaire / administrateur principal.
- Espace opérateur.
- Gestion des pays, devises, corridors, agences, opérateurs et moyens de paiement.
- Création et suivi des transferts internationaux.
- Retrait et paiement au bénéficiaire.
- Validation de tickets de retrait.
- Dépôts / approvisionnements de caisse.
- Gestion des caisses et comptes de liquidité par moyen de paiement.
- Transferts et demandes de liquidités entre opérateurs du même pays.
- Notifications, historique, reçus et rapports.
- Paramétrage des taux, frais, commissions, limites et autorisations.
- Gestion des comptes, sessions et journaux d’audit.

### 3.2 Hors périmètre confirmé ou dépendant d’une décision ultérieure
- Connexion directe à des API bancaires ou Mobile Money : intégration à étudier selon fournisseurs, pays, contrats et disponibilité des API.
- Paiement automatique vers les portefeuilles des bénéficiaires : dépend des partenaires et des autorisations.
- Application native iOS/Android distincte : une interface web responsive/PWA peut être privilégiée au départ, à confirmer.
- Comptabilité réglementaire complète et rapprochement bancaire certifié : à préciser avec le professionnel comptable.
- Gestion de cartes bancaires, crédit, épargne ou portefeuille grand public : non défini dans le périmètre actuel.

## 4. Utilisateurs, rôles et droits

La première version repose sur deux rôles métier principaux.

### 4.1 Propriétaire / administrateur principal
Le propriétaire crée et supervise l’activité. Il accède à une vue globale de la plateforme depuis ordinateur et téléphone.

Droits et responsabilités :
- Créer, modifier, activer, suspendre ou désactiver les pays, corridors, devises, agences et moyens de paiement.
- Créer et gérer les comptes opérateurs.
- Affecter les opérateurs à un pays et à une agence.
- Définir les moyens de paiement accessibles à chaque agence et opérateur.
- Définir les taux de change, frais, commissions et règles de paiement.
- Définir les limites opérationnelles et financières.
- Consulter les transferts, retraits, tickets, mouvements de caisse et historiques.
- Superviser les liquidités par opérateur, agence, pays, devise et moyen de paiement.
- Recevoir les alertes et notifications.
- Examiner et résoudre les litiges de liquidité.
- Bloquer temporairement un opérateur ou une opération.
- Consulter les rapports et exporter les données autorisées.
- Effectuer lui-même des transferts si son compte possède les autorisations correspondantes.

### 4.2 Opérateur
L’opérateur réalise les opérations dans le périmètre de son pays et de son agence.

Droits et responsabilités :
- Créer un transfert si le corridor et les moyens requis sont autorisés.
- Effectuer un retrait ou paiement.
- Vérifier et valider un ticket selon le processus autorisé.
- Rechercher un transfert.
- Consulter son propre historique.
- Enregistrer des dépôts et approvisionnements de caisse.
- Consulter ses soldes détaillés.
- Demander ou transférer des liquidités à un autre opérateur autorisé du même pays.
- Signaler une anomalie ou un litige.
- Consulter ses notifications et gérer les paramètres personnels autorisés.

L’opérateur ne peut pas modifier les taux, les commissions, son rôle, son pays, son agence, son statut, ni les règles définies par le propriétaire. Il ne peut pas consulter les données privées d’autres opérateurs, sauf les informations strictement nécessaires à une demande ou à un transfert de liquidités autorisé.

### 4.3 Contrôle des autorisations
Les droits doivent être vérifiés côté serveur pour chaque action et chaque ressource. Masquer un bouton dans l’interface ne constitue pas une protection suffisante. Les permissions peuvent être affinées par pays, agence, moyen de paiement, type d’opération, seuil et statut du compte.

## 5. Organisation géographique et configuration dynamique

### 5.1 Pays
Le propriétaire doit pouvoir ajouter un pays sans intervention d’un développeur. Chaque pays comporte au minimum :
- Nom et code pays.
- Indicatif téléphonique.
- Une ou plusieurs devises autorisées, selon la configuration.
- Fuseau horaire.
- Langue(s) d’interface éventuelle(s).
- Statut actif/inactif.
- Règles opérationnelles et limites applicables.

### 5.2 Devises
Chaque devise comporte code ISO, nom, symbole, nombre de décimales et statut. Les montants sont stockés en unités monétaires exactes (entiers dans la plus petite unité lorsque pertinent, ou décimales contrôlées), jamais en nombres flottants imprécis.

### 5.3 Corridors internationaux
Un corridor représente une route autorisée entre un pays d’origine et un pays de destination. Il définit :
- Pays et devises d’origine/destination.
- Sens autorisé.
- Taux ou méthode de calcul.
- Frais et commissions applicables.
- Moyens de collecte acceptés à l’origine.
- Modes de paiement possibles à destination.
- Agences autorisées.
- Limites minimales et maximales.
- Documents et contrôles requis.
- Statut actif, suspendu ou fermé.

Le même corridor peut être ouvert dans les deux sens avec des règles distinctes. Les règles et valeurs utilisées sont figées dans chaque transfert au moment de sa création.

### 5.4 Moyens de paiement configurables
**Décision validée :** le propriétaire peut ajouter lui-même les services de paiement depuis les paramètres, sans intervention du développeur.

Exemples possibles selon le pays : espèces, Orange Money, Wave, MTN MoMo, Moov Money, banque ou tout autre service disponible localement. Cette liste est illustrative : la disponibilité réelle doit être vérifiée pays par pays.

Chaque moyen de paiement doit comporter :
- Nom affiché et catégorie (espèces, portefeuille mobile, banque, autre).
- Pays et devise.
- Fournisseur, si applicable.
- Identifiants ou informations nécessaires à l’opération, sans stocker de secrets en clair.
- Statut actif/inactif.
- Agences et opérateurs autorisés.
- Seuils, plafonds et règles éventuelles.
- Paramètres de preuve et de rapprochement.

Le propriétaire peut ajouter, modifier, désactiver et affecter des moyens de paiement. Un moyen déjà utilisé dans des opérations historiques ne doit pas être supprimé physiquement : il est désactivé et reste visible dans l’historique.

### 5.5 Séparation des moyens de paiement
Chaque moyen de paiement dispose d’un compte de liquidité distinct. Les soldes ne doivent pas être fusionnés pour autoriser une opération. Les liquidités en espèces, sur portefeuille mobile et en banque sont indépendantes.

## 6. Parcours général d’un transfert international

### 6.1 Création à l’origine
1. Le client se présente auprès d’un opérateur.
2. L’opérateur sélectionne le pays d’origine, le pays de destination et le corridor disponible.
3. Il saisit les informations de l’expéditeur.
4. Il saisit les informations du bénéficiaire.
5. Il saisit le montant et le moyen utilisé par l’expéditeur pour payer.
6. Le système calcule le taux, les frais, la commission et le montant attendu à destination.
7. L’opérateur vérifie le récapitulatif avec le client.
8. L’opérateur confirme la réception effective des fonds.
9. Le système crée une référence unique et un reçu.
10. Le système enregistre l’événement, notifie le propriétaire et déclenche les SMS prévus.

### 6.2 Informations de l’expéditeur
Champs à configurer selon le corridor et les obligations locales :
- Nom et prénom.
- Téléphone avec indicatif pays.
- Pays de résidence.
- Type et numéro de pièce d’identité, si requis.
- Informations complémentaires exigées par les règles de conformité.
- Consentement et informations relatives aux notifications, lorsque requis.

### 6.3 Informations du bénéficiaire
- Nom et prénom tels qu’ils figurent sur la pièce d’identité, si applicable.
- Téléphone avec indicatif pays.
- Pays de réception.
- Type et numéro de pièce d’identité, si requis.
- Informations complémentaires propres au corridor ou au mode de paiement.

### 6.4 Calcul financier
Le récapitulatif doit distinguer :
- Montant principal remis par l’expéditeur.
- Frais facturés au client.
- Total payé par l’expéditeur.
- Taux appliqué.
- Montant dans la devise de destination.
- Commission de la plateforme / rémunération applicable.
- Montant net que le bénéficiaire doit recevoir.

Le calcul doit être déterministe, explicable et vérifiable. Les arrondis et règles de décimales doivent être définis par devise. Le taux, les frais et les montants calculés sont enregistrés comme instantané financier au moment de la création : une modification future des paramètres ne modifie jamais un transfert existant.

### 6.5 Moyen de paiement de l’expéditeur et moyen de paiement du bénéficiaire
Le moyen par lequel l’expéditeur remet les fonds à l’opérateur est indépendant du moyen par lequel le bénéficiaire reçoit l’argent à destination.

Exemple : l’expéditeur peut payer en espèces dans le pays A, tandis que le bénéficiaire reçoit en espèces ou par portefeuille mobile dans le pays B, si le corridor et les agences le permettent.

Le système doit enregistrer séparément :
- Moyen de collecte à l’origine.
- Moyen prévu de paiement à destination.
- Moyen effectivement utilisé pour le paiement.
- Toute modification approuvée et son motif.

### 6.6 Disponibilité des fonds à destination
La création d’un transfert ne doit pas automatiquement être interprétée comme une preuve que l’opérateur de destination dispose déjà des liquidités. Le système doit distinguer :
- Fonds reçus à l’origine.
- Obligation de paiement créée.
- Liquidités disponibles à destination.
- Liquidités éventuellement réservées.
- Paiement effectivement réalisé.

La mise à disposition financière entre pays peut dépendre d’un mécanisme de trésorerie, d’un partenaire ou d’une compensation externe. Le processus exact de règlement inter-pays devra être défini avant mise en production. Un transfert ne peut être payé que lorsque les fonds sont reconnus disponibles selon les règles configurées.

### 6.7 Notifications automatiques
Après confirmation de réception des fonds :
- SMS à l’expéditeur confirmant que les fonds ont été reçus.
- Notification au bénéficiaire l’informant du transfert et des modalités de retrait, lorsque cette notification est activée et autorisée.
- Notification au propriétaire.
Les messages doivent être personnalisables par langue et pays, et ne doivent pas divulguer plus de données sensibles que nécessaire.

## 7. Retrait et paiement au bénéficiaire

### 7.1 Recherche
L’opérateur peut rechercher une opération par :
- Référence unique.
- Nom du bénéficiaire.
- Téléphone du bénéficiaire.
- Code de ticket, si applicable.

La recherche doit être limitée aux opérations que l’opérateur est autorisé à traiter.

### 7.2 Contrôles obligatoires avant paiement
Le système vérifie :
- Existence du transfert.
- Statut autorisant le paiement.
- Absence d’annulation, de blocage ou de paiement antérieur.
- Disponibilité des fonds à destination.
- Autorisation de l’agence et de l’opérateur.
- Devise, montant et moyen de paiement.
- Absence de réservation incompatible.
- Correspondance entre l’identité du bénéficiaire et les informations enregistrées.
- Validité du ticket si le parcours par ticket est utilisé.

### 7.3 Remise des fonds
L’opérateur remet physiquement ou électroniquement les fonds selon le moyen configuré. Il confirme la remise uniquement après l’avoir réellement effectuée. Le système enregistre l’opérateur, l’agence, la date, l’heure, le moyen, le montant et la référence de preuve éventuelle.

### 7.4 Reçu de paiement
Après confirmation :
- Le statut devient « payé ».
- Un reçu de paiement est généré.
- Le bénéficiaire reçoit une notification/SMS selon les paramètres.
- L’expéditeur peut être informé si le paramétrage le prévoit.
- Le propriétaire reçoit une notification.
- L’opération est inscrite dans l’historique et les rapports.

Un transfert payé ne peut pas être payé une seconde fois. Il ne peut pas être supprimé ou modifié silencieusement.

### 7.5 Changement du moyen de paiement à destination
**Décision validée :** règle flexible selon les paramètres du propriétaire (option C).

Si le moyen prévu n’a pas assez de liquidités :
1. Le système bloque la confirmation sur ce moyen.
2. Il affiche uniquement les alternatives autorisées et disponibles.
3. L’opérateur peut proposer une alternative au bénéficiaire.
4. Le bénéficiaire doit accepter explicitement.
5. Le système enregistre l’ancien moyen, le nouveau moyen, le motif, l’opérateur, la date/heure et l’accord du bénéficiaire.
6. Les éventuels frais ou écarts doivent être traités selon les règles du propriétaire et annoncés avant confirmation.

Aucun changement automatique n’est permis. Le changement ne doit pas modifier sans consentement le montant net convenu. Toute conversion ou frais supplémentaire doit être explicite, calculé et autorisé.

## 8. Retrait par ticket et validation de ticket

### 8.1 Deux parcours de retrait
Le propriétaire peut autoriser, par corridor ou agence :
- **Paiement direct :** l’opérateur recherche le transfert, vérifie l’identité et paie directement.
- **Par ticket :** un premier opérateur vérifie la présentation du bénéficiaire et émet une autorisation/ticket ; le bénéficiaire peut se rendre à un autre point de paiement autorisé du même pays, qui effectue le paiement final.

### 8.2 Ticket
Le ticket doit comporter :
- Code ou identifiant unique difficile à deviner.
- Référence du transfert liée.
- Informations limitées du bénéficiaire.
- Montant et devise.
- Date de création et date d’expiration.
- Statut.
- QR code, si activé.

Le ticket est une autorisation de retrait, pas une preuve de paiement.

### 8.3 Validation
L’opérateur :
1. Scanne le QR code ou saisit le code.
2. Vérifie le ticket et le transfert associé.
3. Vérifie la date d’expiration et le statut.
4. Vérifie l’identité du bénéficiaire.
5. Vérifie les disponibilités et autorisations.
6. Confirme la présentation / validation du ticket.

La validation du ticket ne remet pas l’argent et ne marque pas le transfert comme payé. Le paiement est une action distincte dans « Retrait / Paiement ».

### 8.4 Sécurité du ticket
- Ticket unique, non réutilisable selon les règles.
- Expiration configurable.
- Un ticket déjà utilisé, expiré, annulé ou bloqué est refusé.
- Toute validation est journalisée.
- La validation ne peut pas contourner le contrôle du solde ni le contrôle d’identité.
- Le système empêche les paiements concurrents ou doublons.

## 9. Gestion des liquidités et des caisses

### 9.1 Modèle général
Chaque opérateur dispose de comptes de liquidité distincts, organisés par :
- Pays.
- Agence.
- Opérateur.
- Devise.
- Moyen de paiement.

Chaque compte suit ses propres entrées, sorties, réservations, solde calculé, solde déclaré et historique. Le total agrégé peut être affiché à titre informatif, mais ne doit jamais autoriser un paiement sur un moyen dont le solde disponible est insuffisant.

### 9.2 Types de soldes
- **Solde calculé :** résultat des mouvements enregistrés dans le système.
- **Solde déclaré :** montant physique ou disponible déclaré par l’opérateur.
- **Solde réservé :** montant bloqué pour des opérations en cours.
- **Solde disponible :** solde calculé moins les réservations et autres indisponibilités.
- **Solde vérifié :** montant contrôlé physiquement ou par preuve selon le processus de rapprochement.

La déclaration d’un montant ne doit pas créer artificiellement de liquidité sans trace ni validation prévue.

### 9.3 Page « Ma caisse »
La fonctionnalité comprend :
1. Vue d’ensemble des soldes par moyen de paiement et devise.
2. Entrées et sorties de la journée.
3. Montants réservés et demandes en attente.
4. Déclaration d’ouverture de caisse.
5. Enregistrement des dépôts / approvisionnements.
6. Transferts de liquidités entre opérateurs.
7. Remises au propriétaire, partenaire ou autre agence autorisée.
8. Dépenses autorisées, si cette catégorie est activée.
9. Historique des mouvements.
10. Déclaration d’écart et signalement d’anomalie.

### 9.4 Déclaration d’ouverture
L’opérateur peut déclarer son fonds initial avec :
- Moyen de paiement.
- Devise.
- Montant.
- Date et heure.
- Source.
- Note et preuve éventuelle.
La déclaration doit être auditée et soumise aux contrôles configurés. Elle ne doit pas permettre d’augmenter arbitrairement le solde disponible.

### 9.5 Dépôt / approvisionnement
L’opérateur enregistre un apport réellement reçu :
- Source : propriétaire, partenaire, autre agence ou autre source autorisée.
- Montant et devise.
- Moyen de paiement concerné.
- Référence de transaction ou de reçu.
- Date/heure.
- Preuve éventuelle ou obligatoire selon seuil.
- Commentaire.

Le mouvement est crédité selon le statut et le processus de validation configurés. Le propriétaire est notifié et peut auditer l’opération. Le système ne doit pas confondre une demande d’approvisionnement avec une réception effective.

### 9.6 Sorties de caisse
Les sorties autres que les paiements clients doivent être catégorisées : remise au propriétaire, transfert autorisé, retour à un partenaire, dépense autorisée ou correction. Chaque sortie nécessite un montant, un motif, une référence et un responsable. Les catégories autorisées et seuils sont configurés par le propriétaire.

### 9.7 Rapprochement et écarts
L’opérateur peut comparer le solde calculé au montant effectivement disponible et déclarer un écart avec motif et preuve. Le système conserve l’écart et alerte le propriétaire. Une correction ne doit jamais écraser l’historique : elle doit être un mouvement correctif séparé, justifié et autorisé.

## 10. Demandes et transferts de liquidités entre opérateurs

### 10.1 Règles validées
- Les transferts de liquidités entre opérateurs sont autorisés uniquement entre opérateurs du même pays.
- Même devise et même moyen de paiement des deux côtés.
- Une demande peut être acceptée intégralement ou faire l’objet d’une proposition de montant inférieur.
- Les fonds sont réservés dès l’acceptation de la demande.
- Le destinataire dispose d’un délai de confirmation configurable par le propriétaire.
- Les transferts internes sont gratuits dans la plateforme.
- Les éventuels frais externes d’un fournisseur sont enregistrés séparément.
- Une preuve est obligatoire au-delà d’un seuil configurable par le propriétaire.
- Le propriétaire peut définir des limites financières et opérationnelles et bloquer temporairement un opérateur.
- En cas de contestation de réception, l’opération reste en litige jusqu’à décision du propriétaire.

### 10.2 Demander des fonds
L’opérateur demandeur sélectionne :
- Opérateur sollicité.
- Devise.
- Moyen de paiement.
- Montant souhaité.
- Motif.
- Délai ou urgence, si configuré.
Le système vérifie que les deux opérateurs sont actifs, dans le même pays, autorisés et compatibles avec le moyen/devise demandé.

L’opérateur sollicité peut :
- Accepter la totalité.
- Proposer un montant inférieur.
- Refuser avec motif.
Une acceptation ou contre-proposition déclenche une notification. Les fonds sont réservés dès acceptation du montant convenu, conformément à la règle validée.

### 10.3 Exécution du transfert
1. L’expéditeur confirme qu’il va effectuer le transfert.
2. Le système conserve la réservation.
3. L’expéditeur confirme la remise effective des fonds et fournit la référence/preuve selon seuil.
4. Le destinataire confirme la réception réelle.
5. Après confirmations requises, le système débite l’expéditeur et crédite le destinataire.
6. Le propriétaire reçoit une notification et peut consulter le détail.

Le système doit distinguer demande, acceptation, réservation, remise déclarée, réception confirmée et transfert finalisé. Une demande acceptée n’est pas encore une réception effective.

### 10.4 Litiges
**Décision validée :** en cas de contestation, le mouvement reste en litige jusqu’à décision du propriétaire.
- Les fonds concernés restent bloqués/réservés.
- Les deux opérateurs peuvent fournir explications et preuves.
- Le propriétaire consulte l’historique et décide de confirmer, corriger ou annuler selon les preuves.
- La décision, son auteur, sa date et son motif sont conservés.
- Aucun crédit définitif ne doit être accordé au destinataire avant résolution conforme au processus.

### 10.5 Limites configurables
**Décision validée :** le propriétaire peut configurer individuellement :
- Montant maximal par transfert de liquidités.
- Nombre maximal de transferts par jour.
- Plafond de liquidités par opérateur.
Ces limites peuvent être définies par pays, devise, moyen, opérateur ou agence. Le système doit refuser ou soumettre à approbation toute opération qui les dépasse.

### 10.6 Blocage
**Décision validée :** le propriétaire peut bloquer temporairement les transferts de liquidités d’un opérateur. Le blocage doit avoir un motif, une date, un auteur et un historique. Les opérations déjà en litige ou réservées doivent être traitées explicitement.

### 10.7 Frais et justificatifs
**Décisions validées :**
- Les transferts internes sont gratuits dans la plateforme.
- Les frais externes éventuels sont tracés séparément.
- Le propriétaire configure un seuil à partir duquel la preuve devient obligatoire.
- Il peut rendre la preuve obligatoire pour un moyen de paiement donné, quel que soit le montant.

## 11. Espace propriétaire — pages et fonctionnalités

**Décision UX validée — version 2.0 :** l’espace propriétaire adopte désormais la même logique de navigation par actions que l’espace opérateur. La barre latérale classique est supprimée sur ordinateur comme sur mobile. Le propriétaire accède à un écran d’accueil central composé de grandes cartes d’actions cliquables, organisées en grille sur PC et en deux colonnes sur mobile lorsque la largeur le permet.

Cette simplification concerne la présentation et la navigation, pas les capacités fonctionnelles : le propriétaire conserve l’ensemble de ses droits de supervision, de configuration, de contrôle et de consultation globale. Les huit rubriques ci-dessous restent intégralement disponibles.

**Identité visuelle commune :** fond clair, bleu marine, accents bleu royal, cartes colorées ou sobres selon leur importance, états clairement différenciés, typographie lisible et composants cohérents entre PC et mobile. Les interfaces propriétaire et opérateur partagent le même langage visuel, mais leurs actions, données et permissions restent distinctes.

**Navigation propriétaire sans barre latérale :**
- L’écran d’accueil présente les huit rubriques principales sous forme de cartes d’actions : Tableau de bord, Tous les transferts, Gestion des opérateurs, Activités des opérateurs, Bénéfices et commissions, Notifications, Rapports et historique, Paramètres.
- Chaque carte affiche un intitulé court, une icône cohérente et, lorsque cela est utile, un indicateur discret (nombre d’alertes, opérations en attente ou éléments à traiter).
- Un en-tête compact reste disponible sur toutes les pages : identité de la plateforme, nom et rôle du propriétaire, accès aux notifications, profil et déconnexion.
- Chaque page interne propose un moyen évident de revenir à l’accueil, sans menu latéral permanent. Une navigation secondaire légère peut être utilisée à l’intérieur d’une rubrique si nécessaire, sans recréer une barre latérale.
- Sur mobile, les cartes sont disposées en deux colonnes si l’espace le permet, sinon en une colonne. Les actions critiques restent accessibles sans défilement excessif.
- Sur PC, les cartes utilisent une grille équilibrée avec une hiérarchie visuelle claire. Les tableaux et outils de gestion conservent l’espace nécessaire à leur lecture.
- Les vues détaillées, tableaux, filtres et formulaires ne sont pas remplacés par des cartes : les cartes servent de point d’entrée. Les fonctions métier complètes restent disponibles dans les pages correspondantes.
- Les indicateurs affichés sur l’accueil sont des résumés calculés à partir des données réelles, filtrables selon les droits. Aucun chiffre fictif ou statique ne doit être utilisé en production.
- Les pages propriétaires doivent être conçues en versions PC et mobile. Les composants doivent se réorganiser sans perte de fonctionnalité, avec tableaux adaptatifs, filtres repliables et actions tactiles suffisamment grandes.

### 11.1 Tableau de bord
Le tableau de bord est la page d’accueil par défaut du propriétaire. Il combine un résumé de supervision et les huit cartes d’accès aux rubriques principales. Il ne doit pas devenir un écran chargé : les cartes donnent accès aux fonctions détaillées, tandis que les indicateurs prioritaires restent synthétiques.

Vue synthétique de l’activité :
- Nombre de transferts du jour et période.
- Montants envoyés et payés.
- Transferts en attente, en cours, payés, annulés ou bloqués.
- Commissions / bénéfices estimés et réalisés, selon règles comptables.
- Liquidités disponibles par pays, devise, agence et moyen.
- Alertes de caisse faible, écarts, litiges et opérations inhabituelles.
- Activité des opérateurs et agences.
- Accès rapide aux principales fonctions.
Les indicateurs doivent être filtrables par date, pays, corridor, agence et opérateur.

### 11.2 Tous les transferts
- Liste globale des transferts.
- Recherche par référence, expéditeur, bénéficiaire ou téléphone.
- Filtres par date, pays, corridor, statut, opérateur, agence, devise et moyen.
- Vue détaillée et chronologie complète.
- Montants, taux, frais, commission et montants reçus.
- Statut du paiement et ticket.
- Possibilité de bloquer, mettre en revue ou annuler selon permissions et statut.
- Toute correction est tracée et ne modifie pas silencieusement les données financières historiques.

### 11.3 Gestion des opérateurs
- Création et activation des comptes.
- Affectation pays/agence.
- Informations de contact.
- Permissions et moyens de paiement autorisés.
- Plafonds et limites.
- Statut actif, suspendu ou bloqué.
- Dernière connexion et activité.
- Réinitialisation ou révocation d’accès.
- Consultation des soldes et alertes.
- Historique des actions administratives.

### 11.4 Activités des opérateurs
- Opérations effectuées par opérateur.
- Transferts créés, retraits payés, tickets validés, dépôts et mouvements de caisse.
- Présence d’activité ou absence d’activité sur une période.
- Horodatage et agence.
- Alertes d’anomalies ou d’activité inhabituelle.
- Filtres par pays, agence, opérateur, type et période.

### 11.5 Bénéfices et commissions
- Définition des commissions et frais par corridor, pays, devise, montant ou type d’opération.
- Calcul automatique.
- Affichage des montants envoyés, payés, frais, commissions et bénéfices estimés/réalisés.
- Historique des modifications de règles.
- Instantané des taux et commissions dans chaque transaction.
- Gestion des règles de partage éventuel, si le modèle commercial le prévoit.
Les notions de bénéfice brut, net, revenu et commission doivent être définies avec précision avant la comptabilité de production.

### 11.6 Notifications
- Notifications de nouveaux transferts.
- Confirmation de réception à l’origine.
- Paiements réalisés.
- Tickets validés.
- Dépôts / approvisionnements.
- Demandes et transferts de liquidités.
- Soldes faibles et limites atteintes.
- Litiges, écarts et blocages.
- Connexions ou événements de sécurité importants.
- Messages administratifs.
Le propriétaire peut consulter, filtrer, marquer comme lu et ouvrir l’opération concernée.

### 11.7 Rapports et historique
- Rapports journaliers, hebdomadaires, mensuels et personnalisés.
- Vue consolidée et détail par pays, corridor, agence et opérateur.
- Transferts créés, payés, en attente, annulés.
- Montants par devise.
- Commissions, frais et bénéfices selon définitions configurées.
- Mouvements de caisse, approvisionnements et transferts internes.
- Écarts et litiges.
- Export PDF et tableur (par exemple XLSX/CSV), selon permissions.
- Historique d’audit des modifications sensibles.

### 11.8 Paramètres
Les paramètres doivent regrouper :
- Pays et devises.
- Corridors.
- Agences.
- Moyens de paiement.
- Affectations opérateurs/moyens.
- Taux de change.
- Frais et commissions.
- Modes de retrait (direct / ticket).
- Durée de validité des tickets.
- Délais de confirmation des liquidités.
- Seuils de preuve.
- Plafonds et limites.
- Règles de substitution du moyen de paiement.
- Modèles SMS et notifications.
- Langues, fuseaux horaires et formats.
- Paramètres de sécurité et sessions.
- Informations de la plateforme et coordonnées d’assistance.
Toute modification de configuration doit être datée, attribuée et historisée.

## 12. Espace opérateur — pages et fonctionnalités

L’espace opérateur est volontairement différent d’un tableau de bord administratif classique.

**Décision UX validée :** à l’ouverture, l’opérateur arrive directement sur une page d’actions rapides, sans barre latérale traditionnelle. Les actions sont présentées sous forme de grandes cartes colorées, disposées en deux colonnes sur mobile lorsque l’espace le permet. L’interface doit rester cohérente sur PC et téléphone.

### 12.1 Page 1 — Accueil / actions rapides
Actions principales :
- Nouveau transfert.
- Retrait / Paiement.
- Valider un ticket.
- Dépôts.
- Historique.
- Ma caisse.

Éléments complémentaires :
- Nom de l’opérateur, pays et agence.
- Notifications et alertes essentielles.
- Opérations récentes.
- Opérations en attente ou nécessitant une action.
- Accès au profil et à la déconnexion.
Les actions non autorisées doivent être masquées ou clairement désactivées. Éviter les graphiques complexes et les informations non nécessaires au travail immédiat.

### 12.2 Page 2 — Nouveau transfert
Formulaire guidé, éventuellement en étapes :
1. Choix du pays d’origine, du pays de destination et du corridor.
2. Saisie des informations de l’expéditeur.
3. Saisie des informations du bénéficiaire.
4. Saisie du montant.
5. Sélection du moyen par lequel l’expéditeur remet les fonds.
6. Affichage automatique des frais, taux, total payé et montant à recevoir.
7. Sélection du mode de retrait à destination, parmi les modes autorisés.
8. Récapitulatif et vérification avec le client.
9. Confirmation de réception effective des fonds.
10. Création de la référence, génération du reçu et notifications.

Le formulaire doit signaler les champs obligatoires et les validations. Il doit empêcher la création si le corridor est fermé, les limites dépassées, les informations requises manquantes ou le moyen non autorisé.

### 12.3 Page 3 — Retrait / Paiement
- Recherche par référence, nom, téléphone ou code de ticket.
- Présentation des informations essentielles du transfert.
- Vérification de l’identité du bénéficiaire.
- Vérification du statut et des fonds disponibles.
- Choix du moyen de paiement parmi les moyens autorisés et suffisamment approvisionnés.
- Possibilité de proposer une alternative si les règles du propriétaire l’autorisent et si le bénéficiaire accepte.
- Confirmation de la remise effective.
- Génération du reçu de paiement.
- Notifications et journalisation.

### 12.4 Page 4 — Validation des tickets
- Scan QR ou saisie du code.
- Recherche et vérification du ticket.
- Affichage du transfert lié, du bénéficiaire, du montant, de la devise et de l’expiration.
- Vérification d’identité et d’autorisation.
- Validation de la présentation du bénéficiaire.
- Historique des tickets traités.
La validation ne vaut jamais confirmation du paiement final.

### 12.5 Page 5 — Historique des opérations
- Historique propre à l’opérateur.
- Types : transferts créés, retraits/paiements, tickets validés, dépôts, mouvements de caisse et transferts de liquidités.
- Recherche par référence, nom ou téléphone, selon autorisations.
- Filtres par date, type, statut, devise et moyen de paiement.
- Détail de l’opération et chronologie.
- Consultation, téléchargement et impression des reçus.
- Export si le propriétaire l’autorise.
- Aucune suppression ou modification silencieuse.

### 12.6 Page 6 — Notifications
Catégories :
- Transferts.
- Paiements/retraits.
- Tickets.
- Dépôts et liquidités.
- Demandes de fonds.
- Alertes et anomalies.
- Messages du propriétaire.
Chaque notification contient un titre, un message, une date/heure, une catégorie, un état lu/non lu et un lien vers l’opération concernée. Actions : ouvrir, marquer comme lue, tout marquer comme lu et consulter l’historique. Les informations sensibles doivent être limitées dans les notifications affichées sur écran verrouillé.

### 12.7 Page 7 — Mon compte et profil
- Identité et coordonnées.
- Identifiant opérateur.
- Pays, agence et rôle en lecture seule.
- Modification des champs personnels autorisés.
- Changement de mot de passe.
- Consultation des sessions actives.
- Déconnexion des autres appareils.
- Dernière connexion et historique de connexion.
- Signalement d’une session inconnue.
- Contact du propriétaire et demande d’assistance.
- Déconnexion sécurisée.

### 12.8 Fonction « Ma caisse »
La fonction est accessible depuis l’accueil opérateur et peut être organisée en sous-sections :
- Vue des soldes par moyen et devise.
- Déclaration d’ouverture.
- Dépôts / approvisionnements.
- Demander des fonds.
- Transférer des fonds.
- Sorties autorisées.
- Historique des mouvements.
- Déclaration d’écart / litige.

## 13. Reçus, documents et références

### 13.1 Référence unique
Chaque transfert, paiement, ticket, dépôt et transfert interne de liquidités reçoit un identifiant unique. Les références ne doivent pas être réutilisées.

### 13.2 Reçu de création du transfert
Contenu minimal :
- Référence.
- Date et heure avec fuseau.
- Agence et opérateur.
- Expéditeur et bénéficiaire, selon règles de confidentialité.
- Pays et devises.
- Montant principal, frais, total payé.
- Taux appliqué et montant à recevoir.
- Moyen de collecte à l’origine.
- Mode de retrait prévu.
- Statut.
- Mention indiquant que le reçu de création ne prouve pas le paiement au bénéficiaire.

### 13.3 Reçu de paiement
- Référence du transfert.
- Identité du bénéficiaire selon règles.
- Montant et devise réellement remis.
- Moyen de paiement.
- Date/heure, agence et opérateur payeur.
- Statut payé.
- Identifiant du reçu.
- Éventuelle signature ou preuve selon le processus local.

### 13.4 Reçu / preuve de dépôt et mouvement de caisse
- Référence du mouvement.
- Type de mouvement.
- Source/destination.
- Montant, devise et moyen.
- Date/heure et opérateur.
- Statut et justificatif éventuel.

### 13.5 Ticket de retrait
Le ticket est une autorisation, non un reçu de paiement. Il indique son expiration, son statut et la procédure de retrait, sans exposer inutilement des données personnelles.

Les documents doivent pouvoir être consultés, téléchargés et imprimés en PDF. Les formats, langues et mentions légales sont configurables selon le pays.

## 14. Statuts et cycle de vie

Les statuts précis doivent être normalisés dans le système. Proposition de référence :

### 14.1 Transfert
- Brouillon (si brouillon autorisé).
- Enregistré / fonds reçus à l’origine.
- En attente de disponibilité / règlement à destination.
- Disponible pour retrait.
- Ticket émis (si applicable).
- Présentation / ticket validé.
- Paiement en cours.
- Payé.
- En revue / bloqué.
- Annulé.
- Expiré, si une règle d’expiration s’applique.

Les événements doivent être conservés dans une chronologie. Le système doit éviter les transitions incohérentes, par exemple « payé » avant disponibilité des fonds.

### 14.2 Ticket
- Créé.
- Valide.
- Présenté / validé.
- Utilisé / consommé selon le parcours.
- Expiré.
- Annulé.
- Bloqué.

### 14.3 Demande de liquidités
- Brouillon.
- Envoyée.
- Acceptée.
- Proposition partielle.
- Refusée.
- Réservation effectuée.
- Remise déclarée par l’expéditeur.
- Réception confirmée.
- Finalisée.
- Contestée / en litige.
- Annulée / expirée selon règles.

Les transitions et leurs effets sur les soldes doivent être définis et testés avant production.

## 15. Notifications et communications

Canaux possibles :
- Notifications dans l’application.
- SMS.
- Notifications push / PWA, si prises en charge.
- Courriel pour les alertes administratives, si activé.

Événements à notifier :
- Création d’un transfert.
- Confirmation de réception à l’origine.
- Transfert disponible à destination.
- Paiement réalisé.
- Ticket émis, validé, expiré ou annulé.
- Dépôt reçu, en attente ou contesté.
- Demande de liquidités reçue, acceptée, partiellement acceptée ou refusée.
- Transfert interne envoyé/reçu.
- Écart ou litige.
- Solde bas ou seuil atteint.
- Blocage d’un compte ou d’une opération.
- Connexion inhabituelle ou changement de sécurité.

Les modèles doivent être personnalisables et traduisibles. Le système doit enregistrer l’état d’envoi, les erreurs et les tentatives, sans considérer un SMS comme preuve de remise d’argent.

## 16. Recherche, filtres et exports

Toutes les listes importantes doivent proposer :
- Recherche pertinente.
- Filtres par période et statut.
- Filtres par pays, devise, agence, opérateur et moyen lorsque le rôle le permet.
- Tri et pagination.
- Détail de l’élément et chronologie.
- Export contrôlé.

Les exports doivent respecter les permissions et minimiser les données personnelles. Les journaux d’audit ne doivent pas être modifiables par les opérateurs.

## 17. Sécurité, confidentialité et audit

### 17.1 Authentification
- Connexion sécurisée.
- Mots de passe stockés sous forme de hachage robuste avec sel.
- Politique de mot de passe et protection contre les tentatives répétées.
- Expiration et révocation de session.
- Déconnexion des appareils.
- Authentification multifacteur recommandée pour le propriétaire et les actions sensibles.

### 17.2 Autorisations et isolation
- Contrôle des droits côté serveur.
- Isolation des données par rôle, pays, agence et opérateur.
- Accès minimal nécessaire.
- Vérification de propriété de chaque ressource à chaque requête.
- Journalisation des refus d’accès significatifs.

### 17.3 Protection des données
- Chiffrement des communications en transit.
- Chiffrement au repos pour les données sensibles selon architecture.
- Gestion sécurisée des secrets et clés.
- Masquage des données personnelles dans les vues et notifications lorsque nécessaire.
- Politique de conservation, archivage et suppression conforme aux obligations applicables.

### 17.4 Journal d’audit
Tracer au minimum :
- Création et modification des transferts.
- Changements de taux, frais et commissions.
- Paiements et validations de tickets.
- Dépôts, sorties, réservations et transferts internes.
- Corrections, annulations et litiges.
- Modifications de pays, devises, moyens, limites et permissions.
- Connexions, changements de mot de passe et blocages.
Chaque événement comprend acteur, action, objet, date/heure, contexte utile et ancienne/nouvelle valeur lorsque pertinent. Les journaux doivent être protégés contre l’altération.

### 17.5 Prévention des fraudes et erreurs
- Références uniques.
- Idempotence des actions financières.
- Verrouillage ou réservation atomique avant paiement.
- Protection contre double clic, double soumission et requêtes concurrentes.
- Détection des montants anormaux et dépassements.
- Vérification de l’identité.
- Alertes d’écarts et de comportements inhabituels.
- Pas de suppression physique d’opérations financières finalisées.
- Annulation et correction par écritures compensatoires tracées.

### 17.6 Conformité réglementaire
Les transferts internationaux et les opérations en espèces/mobile money sont soumis à des règles variables selon les pays : licences, KYC, lutte contre le blanchiment et le financement du terrorisme, sanctions, plafonds, conservation des dossiers, protection des consommateurs, fiscalité, protection des données, change et contrôle des mouvements transfrontaliers.

Le logiciel doit pouvoir supporter les contrôles et documents requis, mais **la conformité ne peut pas être déclarée acquise par le seul fait d’implémenter ces fonctionnalités**. Une validation juridique et réglementaire dans chaque pays et auprès des partenaires concernés est obligatoire avant exploitation.

## 18. Exigences non fonctionnelles et techniques

### 18.1 Interfaces
- Application web responsive, utilisable sur ordinateur, tablette et smartphone.
- Approche mobile-first pour les opérateurs.
- Espace propriétaire avec navigation administrative.
- Espace opérateur orienté actions, sans barre latérale classique.
- Temps de chargement optimisé et formulaires courts.
- Accessibilité, lisibilité et contrastes suffisants.
- Gestion des fuseaux horaires et formats locaux.

### 18.2 Architecture
Architecture recommandée à confirmer au lancement technique :
- Frontend web responsive / PWA.
- Backend API sécurisé.
- Base de données relationnelle transactionnelle.
- Service de notifications SMS/push/e-mail.
- Stockage sécurisé des justificatifs.
- Tâches asynchrones pour notifications et rapports.
- Journalisation et supervision centralisées.

Le choix exact des langages, frameworks, hébergement, fournisseur SMS et stockage est à arrêter dans le dossier d’architecture technique.

### 18.3 Intégrité financière
- Transactions atomiques pour les mouvements de caisse.
- Montants stockés sans erreur d’arrondi flottant.
- Comptes séparés par devise et moyen.
- Écritures équilibrées pour chaque transfert interne.
- Réservation de fonds et contrôle de concurrence.
- Historique immuable ou append-only pour les événements financiers.
- Sauvegardes et tests de restauration.

### 18.4 Disponibilité et performance
Les objectifs chiffrés (SLA, temps de réponse, disponibilité, RPO/RTO) doivent être définis avec l’hébergeur et le budget. La plateforme doit au minimum :
- Supporter plusieurs pays et opérateurs simultanément.
- Gérer des pics d’activité sans double traitement.
- Prévoir surveillance, alertes et journalisation.
- Reprendre après incident sans perdre les écritures confirmées.

### 18.5 Connectivité et fonctionnement dégradé
La disponibilité réseau peut varier selon les agences. La stratégie hors ligne doit être définie avant développement. Par défaut, aucune opération financière ne doit être considérée comme finalisée hors ligne sans mécanisme de synchronisation et de prévention des doublons explicitement conçu et testé. Une PWA peut faciliter l’accès, mais ne garantit pas à elle seule le fonctionnement hors ligne sécurisé.

## 19. Modèle de données — entités principales

Entités à prévoir, à détailler dans le modèle logique :
- Utilisateur / compte.
- Rôle / permission.
- Pays.
- Devise.
- Corridor.
- Agence.
- Opérateur et affectations.
- Fournisseur / moyen de paiement.
- Compte de liquidité.
- Mouvement de caisse.
- Déclaration de solde / rapprochement.
- Transfert international.
- Expéditeur.
- Bénéficiaire.
- Taux et instantané financier.
- Frais / commission.
- Paiement / décaissement.
- Ticket.
- Demande de liquidités.
- Transfert interne de liquidités.
- Réservation de fonds.
- Preuve / pièce jointe.
- Notification / modèle de message.
- Reçu / document.
- Litige / anomalie.
- Journal d’audit.
- Session / événement de sécurité.

Les données financières historiques doivent conserver les références aux paramètres appliqués à l’époque, sans dépendre des valeurs actuellement configurées.

## 20. Règles métier essentielles — synthèse non négociable

1. L’expéditeur et le bénéficiaire sont identifiés selon les règles du corridor.
2. Le moyen de paiement à l’origine est distinct du moyen de paiement à destination.
3. Les taux, frais et montants sont figés lors de la création du transfert.
4. Un transfert créé n’implique pas automatiquement que les fonds sont disponibles à destination.
5. Un paiement exige une disponibilité réelle et vérifiée des fonds dans le compte concerné.
6. Le solde d’un moyen ne peut pas compenser automatiquement le solde d’un autre moyen.
7. Aucun changement de moyen de paiement à destination sans autorisation et accord du bénéficiaire.
8. La validation d’un ticket ne vaut pas paiement.
9. Un transfert payé ne peut pas être payé une seconde fois.
10. Les opérateurs ne voient que les données nécessaires à leurs fonctions.
11. Les mouvements financiers ne sont jamais supprimés ou modifiés silencieusement.
12. Les liquidités entre opérateurs ne sont transférées qu’au sein du même pays, même devise et même moyen.
13. Les fonds sont réservés dès acceptation d’une demande de liquidité.
14. Un litige reste bloqué jusqu’à décision du propriétaire.
15. Les transferts internes sont gratuits dans la plateforme ; les frais externes sont enregistrés séparément.
16. Les preuves sont obligatoires au-delà du seuil défini par le propriétaire, avec possibilité d’obligation permanente par moyen.
17. Le propriétaire peut définir plafonds, limites et blocages temporaires.
18. Toute action sensible est horodatée et attribuée à son auteur.

## 21. Critères de recette et tests d’acceptation

La plateforme ne peut être considérée comme prête que si, au minimum, les scénarios suivants passent :

### 21.1 Configuration
- Le propriétaire ajoute un pays, une devise et un moyen de paiement.
- Il crée un corridor et affecte des moyens aux agences/opérateurs.
- Un opérateur ne voit que les options autorisées.
- La désactivation d’un moyen n’efface pas l’historique.

### 21.2 Transfert
- Un opérateur crée un transfert valide et reçoit une référence unique.
- Les calculs et le reçu correspondent aux paramètres figés.
- Un changement ultérieur de taux ne modifie pas le transfert existant.
- Les champs requis et plafonds sont contrôlés.
- Les SMS et notifications sont tracés.

### 21.3 Paiement
- Le paiement est refusé si le transfert est déjà payé, annulé, bloqué ou non financé.
- Le paiement est refusé si le solde du moyen choisi est insuffisant.
- Un autre moyen n’est proposé que s’il est autorisé et disponible.
- Le changement est enregistré avec accord du bénéficiaire.
- Une seule confirmation de paiement peut réussir, même en cas de requêtes simultanées.

### 21.4 Ticket
- Un ticket valide est retrouvé par QR/code.
- Un ticket expiré, annulé ou déjà utilisé est refusé.
- La validation du ticket ne marque pas le transfert comme payé.
- Le paiement final reste soumis aux contrôles normaux.

### 21.5 Caisse et liquidités
- Les comptes par devise et moyen restent indépendants.
- Un dépôt confirmé met à jour le bon compte et l’historique.
- Une déclaration seule ne crée pas artificiellement des fonds.
- Une demande de liquidité peut être acceptée partiellement.
- Les fonds sont réservés à l’acceptation.
- Le transfert interne exige même pays, devise et moyen.
- Le destinataire doit confirmer la réception.
- Un litige bloque le mouvement jusqu’à décision du propriétaire.
- Les seuils de preuve et plafonds sont appliqués.

### 21.6 Sécurité et audit
- Un opérateur ne peut pas consulter les données d’un autre opérateur sans autorisation.
- Les actions interdites sont refusées côté serveur.
- Les opérations sensibles apparaissent dans les journaux.
- Les corrections conservent les anciennes valeurs et leur justification.
- Les sessions peuvent être révoquées.
- Les sauvegardes peuvent être restaurées.

## 22. Livrables attendus

1. Maquettes UX/UI validées pour les espaces propriétaire et opérateur, en version ordinateur et mobile.
2. Architecture technique et modèle de données.
3. Backend/API documenté.
4. Frontend responsive.
5. Gestion des rôles et permissions.
6. Modules transferts, retraits, tickets, caisses et liquidités.
7. Paramètres dynamiques pays/devises/moyens/corridors.
8. Notifications et génération de reçus PDF.
9. Rapports et exports.
10. Tests unitaires, intégration, sécurité et recette métier.
11. Documentation d’installation, administration et exploitation.
12. Formation et guide utilisateur.
13. Procédure de sauvegarde, restauration et gestion d’incident.

## 23. Points à arbitrer avant le lancement de production

Ces éléments ne doivent pas être inventés ni considérés comme déjà validés :
1. Pays de lancement et corridors effectivement autorisés.
2. Entités juridiques, licences et partenaires de règlement inter-pays.
3. Fournisseurs SMS et coûts par pays.
4. API disponibles et contrats avec banques / Mobile Money.
5. Règles KYC/AML et documents obligatoires par corridor.
6. Modèle exact de règlement et de compensation entre pays.
7. Formule précise des taux, frais, commissions et bénéfices.
8. Qui finance les liquidités de destination et à quel moment le transfert devient payable.
9. Délais d’expiration des transferts et tickets.
10. Seuils exacts des limites, preuves obligatoires et alertes.
11. Délai de confirmation de réception des transferts internes.
12. Traitement des annulations, remboursements et erreurs après paiement.
13. Politique de conservation des données et justificatifs.
14. SLA, hébergement, sauvegardes, RPO/RTO et budget d’exploitation.
15. Choix définitif entre PWA et applications natives.
16. Langues, formats de reçus et mentions légales par pays.

## 24. Conclusion

La plateforme doit être construite autour d’un principe central : **chaque transfert et chaque mouvement de liquidité doit être vérifiable de son origine à sa finalisation**. L’espace propriétaire fournit la supervision globale et la configuration ; l’espace opérateur permet d’exécuter rapidement les opérations locales. Les règles de séparation des soldes, de disponibilité réelle des fonds, de confirmation de paiement, de gestion des tickets et de traçabilité sont essentielles à la fiabilité du système.

Ce cahier des charges constitue la base fonctionnelle de référence. Les points d’arbitrage listés devront être décidés avant le déploiement réel dans chaque pays.

## Historique des versions

- **Version 1.0 — 11 décembre 2026 :** cadrage fonctionnel et technique initial.
- **Version 2.0 — 11 décembre 2026 :** refonte de la navigation de l’espace propriétaire. Suppression de la barre latérale sur PC et mobile, adoption d’un accueil par grandes cartes d’actions, maintien des huit rubriques et de toutes les fonctionnalités de supervision. L’espace opérateur conserve son interface par actions rapides.

