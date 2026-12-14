# Une Barrière se reconnaît à son type, et n'entre dans aucune mesure

Un Projet peut poser une barrière sur un ticket (`bd gate create`, vérifié avec bd 1.3.1) : un ticket de type `gate` dont le ticket retenu dépend (`blocks`), et qui attend quelque chose, dit dans la colonne `await_type` (`human`, `timer`, `gh:pr`, `gh:run`, `bead`). `bd gate resolve` la ferme, sans raison de clôture. Throughline la lisait comme un ticket ordinaire : ouverte, elle était un Prêt, comptait parmi les Arrivées, le Stock et le WIP ; levée, elle était une Livraison. Un Projet en comptait une vingtaine, « Gate: human », en Prêt, qui faussaient le Débit, l'Âge des Prêts et le Stock.

Nous ajoutons la **Barrière** (CONTEXT.md) : un ticket de type `gate`. Ce n'est pas du travail. Elle sort de toutes les mesures et des colonnes du kanban par la même règle que l'Epic, une seule, `isMeasured` (`src/domain/measured.ts`) : les métriques, les Signaux, le Rapport de rétrospective, « Depuis votre dernière visite », les Enfants d'une Epic, la palette et les cartes du tableau l'appliquent tous. Sa levée n'est ni une Livraison, ni un Abandon, ni un Renoncement. Le ticket qu'elle retient reste en Blocage tant qu'elle est ouverte, comme par n'importe quel ticket, et dit ce qu'il attend : « Attend l'utilisateur », avec la raison, ou « Attend une PR », « Attend un run de CI »… Les Barrières humaines ouvertes de tous les Projets se lisent sous « Vous attendent », sur la page « À regarder ». Mise en œuvre : bdesk-pg9.

**Le type, jamais le titre.** « Gate: human » n'est qu'un titre par défaut, que l'utilisateur peut changer ; le type est ce que bd écrit et lit lui-même.

**La raison se lit sur la ligne « Reason: » de la description**, que bd génère (`Ad-hoc gate blocking <id>`, une ligne vide, puis `Reason: <texte>` si une raison est donnée). C'est la seule information que l'app tire d'une description, une exception assumée à « on ne devine rien au texte » (ADR 0008, 0009) : la règle refuse de deviner une cause dans un texte libre, et ici rien ne se devine. Ce qu'attend la Barrière vient de sa colonne `await_type`. La raison est un champ que bd écrit à une place fixe, sous une clé fixe, et que l'app recopie telle quelle, sans l'interpréter ni la classer. Si la ligne manque ou change de forme, la Barrière s'affiche sans raison : rien de faux, une information en moins. Le serveur ne lit les descriptions que des Barrières, au Dernier commit, et ne renvoie que la raison.

## Considered Options

- **Reconnaître une Barrière à son titre** (« Gate: … ») : rejeté. Le titre est libre ; un ticket ordinaire peut le porter, une Barrière en changer.
- **En faire un Statut de relais** (`awaiting_human`) : rejeté. Une Barrière n'est pas le ticket qu'on valide, mais une attente posée sur lui ; la compter À valider gonflerait la Capacité de décision et la Porte humaine saturée de tickets qui ne sont pas du travail à juger, et une Barrière `timer` ou `gh:run` n'attend personne.
- **En faire un Signal** : rejeté. Un Signal se calcule sur l'historique, avec un seuil ; une Barrière humaine attend l'utilisateur dès qu'elle est posée.
- **Un événement de « Depuis votre dernière visite » à sa levée** (le fil de ce qui s'est passé) : rejeté. Lever une Barrière n'est ni une Livraison ni une Décision ; le ticket retenu, lui, sort de son Blocage, ce que les mesures voient déjà.
- **Ne pas lire la raison**, ou renvoyer toute la description : rejetés. Sans raison, « Attend l'utilisateur » ne dit pas quoi faire ; toute la description, pour chaque ticket, alourdirait chaque lecture du tableau pour une ligne.

## Consequences

- **Le Débit, les Arrivées, le Stock, le WIP et l'Âge des Prêts baissent** dans les Projets qui posent des Barrières, et c'est le but : ils ne comptaient pas du travail. Comme toute mesure, ils changent rétroactivement (ADR 0001).
- **Le Blocage ne change pas.** Le ticket retenu est en Blocage tant que la Barrière est ouverte : son Attente de dépendance, sa phase de Blocage en cours de travail et le Blocage long se comptent comme avant.
- **Une base d'avant les colonnes `await_*`** reste lisible, par la même jointure naturelle que l'Outcome visé (ADR 0009) : ses Barrières disent seulement qu'elles attendent « une condition », avec leur raison.
- **Le panneau d'une Barrière s'ouvre par son identifiant**, depuis le ticket qu'elle retient ou « Vous attendent ». Elle n'est ni une carte du tableau ni une ligne de la palette.
