.PHONY: help install data extract amenities build web-dev web-build test test-py test-web e2e lint all clean

help: ## Affiche cette aide
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36m%-10s\033[0m %s\n", $$1, $$2}'

install: ## Installe les dépendances Python et web
	uv sync --group dev
	cd web && npm ci

extract: ## PDF DGI -> data/interim/extracted_raw.csv (~30 s)
	uv run immoref extract

amenities: ## Récupère hôpitaux, écoles, universités, mosquées (OpenStreetMap / Overpass) -> data/processed
	uv run immoref amenities

build: ## Nettoie, rattache aux polygones et génère web/public/data + data/processed
	uv run immoref build

data: extract build ## Pipeline de données complet

web-dev: ## Serveur local de développement  ->  http://localhost:5173
	@test -f web/public/data/meta.json || $(MAKE) data
	cd web && npm run dev -- --open

web-build: ## Build de production dans web/dist
	cd web && npm run build

test-py: ## Tests du pipeline
	uv run --group dev pytest -q

test-web: ## Tests unitaires et composants (Vitest) + typage
	cd web && npm run typecheck && npm test

e2e: ## Tests de bout en bout (Playwright / Chromium)
	cd web && npx playwright install chromium && npx playwright test

test: test-py test-web ## Tous les tests rapides

all: data test web-build ## Tout enchaîner : données, tests, build

clean: ## Supprime les artefacts de build
	rm -rf web/dist web/coverage web/test-results web/playwright-report
