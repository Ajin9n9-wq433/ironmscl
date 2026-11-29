# Installer IronMSCL sur iPhone avec SideStore (sans Mac)

IronMSCL est compilé par GitHub Actions (workflow `ios-sideload.yml`) en un `.ipa` non signé.
SideStore le signe sur ton iPhone avec ton Apple ID gratuit et le renouvelle tout seul.

## À savoir avant de commencer

- Utilise un **Apple ID dédié** à ça, pas ton compte principal. SideStore s'y connecte pour
  signer l'app.
- Un Apple ID gratuit autorise **3 apps sideloadées** et **10 identifiants d'app par semaine**.
  C'est pour ça que cette version n'a ni app Apple Watch, ni widgets, ni Live Activity, ni Garmin.
- La signature dure **7 jours** (voir plus bas).

## 1. Installer SideStore (une seule fois, depuis un ordinateur)

1. Suis le guide officiel : <https://docs.sidestore.io/docs/installation/prerequisites>
   (iMac, Windows ou Linux). Il faut iTunes/Finder, iCloud, et activer le mode développeur sur
   l'iPhone (Réglages, Confidentialité et sécurité, Mode développeur).
2. Installe SideStore sur l'iPhone, branché en USB, avec l'Apple ID dédié.
3. Fais confiance au profil : Réglages, Général, VPN et gestion de l'appareil.
4. Dans SideStore, installe le **VPN de rafraîchissement local** (LocalDevVPN / StosVPN selon
   la version du guide) : c'est lui qui permet à l'iPhone de renouveler les apps sans ordinateur.

## 2. Ajouter la source d'IronMSCL

Dans SideStore, onglet **Sources**, bouton **+**, puis colle :

```
https://github.com/Ajin9n9-wq433/<nom-du-depot>/releases/download/latest-sideload/apps.json
```

Remplace `<nom-du-depot>` par le nom du dépôt GitHub. Ensuite, onglet **Parcourir**, IronMSCL,
**Obtenir**.

## 3. Mettre à jour

Chaque push sur la branche principale (ou un lancement manuel de « iOS sideload » dans l'onglet
Actions) fabrique un nouvel `.ipa` et remplace la release `latest-sideload`. Le numéro de build
augmente à chaque fois, donc SideStore voit la mise à jour dans l'onglet **Mes apps** après
un rafraîchissement de la source (tirer vers le bas). Tes données restent : elles sont dans
l'app, pas dans l'`.ipa`.

## 4. Quand les 7 jours expirent

- Si SideStore tourne et que le VPN local est actif, il **rafraîchit l'app tout seul** avant
  l'échéance (il faut ouvrir SideStore de temps en temps, et avoir du réseau).
- Si le délai passe quand même, l'app ne s'ouvre plus (elle « plante » à l'ouverture). Tes données
  ne sont pas effacées : ouvre SideStore, **Rafraîchir tout**, et l'app revient.
- Fais une **sauvegarde** (Réglages, export) de temps en temps, par prudence.
- Si tu dépasses la limite d'identifiants de la semaine, attends quelques jours.

## Les images d'exercices

Le dépôt et les releases sont **publics** (c'est ce qui rend les minutes Mac gratuites). Les
images et animations d'exercices appartiennent à Gym visual et ne sont pas sous licence AGPL
(voir `NOTICE.md`). Par prudence, la compilation automatique ne les met **pas** dans l'`.ipa`.
Pour les inclure : onglet Actions, « iOS sideload », Run workflow, cocher `include_media`.
Lis d'abord `NOTICE.md` : c'est à toi de juger si ton usage le permet.
