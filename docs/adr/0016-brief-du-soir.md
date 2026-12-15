# Le Brief du soir appartient au navigateur

Depuis l’accueil, on peut garder plusieurs notes sur une journée, même sans Projet. L’ouverture propose aujourd’hui dans le [fuseau du navigateur](0004-fuseau-du-navigateur-pour-les-metriques.md). On peut choisir hier, par exemple juste après minuit. Le jour civil de la note reste celui du choix, même si le fuseau change pendant la saisie. Le rappel « À reprendre » réunit les questions encore ouvertes des jours strictement antérieurs au jour local. La page revoit le jour à la minute et au retour dans l’onglet.

Chaque ligne de question porte sa propre résolution. Lors d’une modification, le texte, sans les blancs de début et de fin, permet de retrouver cet état indépendamment de l’ordre des lignes. Les répétitions reprennent chacune une occurrence, dans l’ordre. Une formulation nouvelle ouvre une question. Résoudre ou rouvrir conserve le texte dans sa note.

Le contexte facultatif garde les identifiants du Projet et, le cas échéant, de l’Epic et de l’épisode déjà reçus dans le [Brief du matin](0015-brief-du-matin-proactif.md). Deux Projets peuvent se succéder à la même adresse. Une empreinte locale du dossier et du préfixe permet de retrouver le nom courant et de proposer le lien vers l’épisode. Sans empreinte concordante, seuls les identifiants restent visibles. Le carnet ne garde aucun chemin et la copie omet l’empreinte. Deux Projets de même préfixe installés successivement dans le même dossier restent indiscernables.

Ces notes personnelles ne changent ni les faits des Projets, ni les épisodes, ni les validations ou les mesures. Seule la commande de copie met le texte dans le presse-papiers.

## Conservation et limites

L’enregistrement explicite écrit une clé `throughline:evening:<id>` par note dans `localStorage`, en JSON version 1. Les onglets de la même origine partagent les notes. Chaque écriture compare la version relue avec celle de départ et vérifie son résultat. Web Locks sérialise ces opérations sur une même note quand il est disponible. Sans lui, deux modifications strictement simultanées de cette même note peuvent se croiser. Un conflit détecté laisse le texte en saisie et permet de l’enregistrer séparément.

Une note illisible reste intacte. Un refus ou un dépassement de quota laisse le texte copiable. Si la vérification échoue après une écriture, le brouillon garde la clé et le contenu tenté pour reconnaître la note au prochain essai. Les brouillons restent en mémoire jusqu’à l’enregistrement ou l’abandon. La fermeture normale prévient en cas de saisie, une interruption brutale peut la perdre. Les notes ne sont ni chiffrées ni synchronisées entre appareils. Changer d’adresse ou de profil change de carnet et effacer les données du site supprime les notes.
