# Du Brief du soir à la copie du Bilan hebdomadaire

Une observation personnelle peut être utile à l’équipe sans être un fait du Projet. La personne prépare une contribution dans sa note puis, dans le [Bilan hebdomadaire](0013-bilan-hebdomadaire.md), choisit de la joindre à la copie complète. Throughline n’envoie rien et n’écrit rien dans le Projet. Il ne vérifie pas la preuve. Les Épisodes d’apprentissage, les indicateurs et Learning Velocity restent fondés sur les seuls Projets.

## Un instantané par note

La préparation reprend uniquement le champ « Ce qu’on a appris ». La personne peut le réécrire et choisit un Projet, un type de source parmi les quatre de l’[ADR 0012](0012-apprentissage-sur-l-epic.md) et une référence. L’Epic et l’épisode sont conservés si le Projet correspond. Le lundi de la semaine se déduit du jour civil de la note au premier ajout, sans conversion de fuseau. Si un changement de fuseau rend la semaine future pendant la saisie, le brouillon reste ouvert et l’ajout est suspendu.

La même clé du [carnet](0016-brief-du-soir.md) passe en version 2 avec la contribution. Elle garde les protections contre les conflits et les mêmes limites de stockage. Modifier la note ne touche pas à la contribution. L’épisode de l’instantané reste prioritaire pour son Projet. Un retour explicite au Projet de la note en retrouve l’épisode si l’origine concorde. Chaque enregistrement explicite de la contribution crée une nouvelle révision locale. Un retrait confirmé ramène la note en version 1. Supprimer la note retire aussi sa contribution et « Enregistrer à part » crée une note privée.

## Quel Projet a fourni les faits ?

Après une reconnexion, la liste des Projets peut encore désigner un autre dossier de même nom et de même identifiant. Une autre base peut aussi remplacer la première au même chemin. La réponse existante de `GET /api/projects/:projectId/learning` porte donc un champ facultatif `projectOrigin`, l’empreinte du dossier et du préfixe ([ADR 0016](0016-brief-du-soir.md)).

Pour cette route, le serveur vérifie que l’empreinte technique des fichiers reste stable pendant la lecture. Si elle a changé depuis le scan, par exemple après un commit, la requête des Epics vérifie aussi le préfixe au Dernier commit, même sans Epic. Cela ne lance aucune requête ni aucun processus supplémentaire. L’empreinte technique reste sur le serveur. En cas de doute sur la base ou son préfixe, le serveur omet `projectOrigin`.

Le navigateur ne transmet rien du carnet. Si l’origine manque ou diffère de celle du Projet dans la liste, le bilan reste lisible et copiable, les contributions disparaissent et leur sélection est oubliée.

## Un choix à la copie

Le bilan reçoit seulement les observations préparées pour son Projet (identifiant et empreinte concordants) et sa semaine, leur date, leur épisode éventuel, leur preuve et leur révision. Les cases sont initialement décochées. Changer de Projet, de semaine, de fuseau ou de langue réinitialise le choix. À la relecture du carnet, tout retrait ou changement de révision ou de contenu annule le choix, même pendant un geste au clavier. Le clic relit la sélection avant la copie, même si la notification d’un autre onglet tarde.

L’aperçu complet et le presse-papiers utilisent le même texte. Les contributions sélectionnées y forment une rubrique distincte dont chaque ligne personnelle est en retrait pour rester littérale en Markdown. La copie anonyme ne reçoit aucune donnée du carnet, même agrégée. Le retrait local n’efface pas les textes déjà copiés.
