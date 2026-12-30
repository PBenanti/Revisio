#!/usr/bin/env bash
# Prepara il progetto Firebase e pubblica Revisio. Da eseguire in Google Cloud Shell,
# dalla cartella del repository, dopo aver creato il progetto nella console Firebase
# e attivato il provider Google in Authentication.
#   bash scripts/firebase-setup.sh ID_PROGETTO tuo.indirizzo@esempio.it
set -euo pipefail

PROJECT="${1:?Uso: bash scripts/firebase-setup.sh ID_PROGETTO EMAIL}"
EMAIL="${2:?Uso: bash scripts/firebase-setup.sh ID_PROGETTO EMAIL}"
FIREBASE="npx -y firebase-tools"

echo "1/5 · API di Firestore, Google Docs, Google Drive e Apps Script"
gcloud services enable firestore.googleapis.com docs.googleapis.com script.googleapis.com drive.googleapis.com --project "$PROJECT"

echo "2/5 · Database Firestore in Europa"
gcloud firestore databases describe --database="(default)" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud firestore databases create --database="(default)" --location=eur3 --project "$PROJECT"

echo "3/5 · App web"
$FIREBASE apps:list WEB --project "$PROJECT" | grep -q "Revisio" ||
  $FIREBASE apps:create WEB Revisio --project "$PROJECT"

echo "4/5 · Regole di accesso riservate a $EMAIL"
sed -i "s/EMAIL_AUTORIZZATA/$EMAIL/" firestore.rules
grep -q "\"$EMAIL\"" firestore.rules || { echo "firestore.rules contiene già un altro indirizzo: correggilo a mano."; exit 1; }

echo "5/5 · Build e pubblicazione"
npm ci
npx next build
$FIREBASE deploy --only hosting,firestore:rules --project "$PROJECT"

echo
echo "Numero del progetto, da inserire in Apps Script → Impostazioni progetto → Cambia progetto:"
gcloud projects describe "$PROJECT" --format="value(projectNumber)"
