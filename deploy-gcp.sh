#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-southamerica-east1}"
SERVICE="${SERVICE:-euquerovantagens-poc}"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "Erro: instale o Google Cloud CLI (gcloud) antes de continuar." >&2
  exit 1
fi

if [[ -z "$PROJECT_ID" || "$PROJECT_ID" == "(unset)" ]]; then
  echo "Erro: defina PROJECT_ID com o ID de um projeto GCP com faturamento ativo." >&2
  echo 'Exemplo: export PROJECT_ID="meu-projeto-gcp"' >&2
  exit 1
fi

echo "Projeto: $PROJECT_ID"
echo "Região: $REGION"
echo "Serviço: $SERVICE"

gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  --project="$PROJECT_ID"

gcloud run deploy "$SERVICE" \
  --source "$SCRIPT_DIR" \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --allow-unauthenticated \
  --max=1 \
  --memory=512Mi \
  --cpu=1 \
  --port=8080

echo "URL do serviço:"
gcloud run services describe "$SERVICE" \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --format='value(status.url)'
