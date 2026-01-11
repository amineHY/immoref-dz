import csv
import json
import unicodedata
from pathlib import Path

def normalize(text):
    text = unicodedata.normalize('NFD', text)
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    text = text.lower()
    for ch in ['-', '_', "'", '.', ',']:
        text = text.replace(ch, ' ')
    return ' '.join(text.split())

ROOT = Path(__file__).resolve().parent
GEO_PATH = ROOT / 'vis' / 'public' / 'algeria-communes.geojson'
CSV_PATH = ROOT / 'output_data' / 'filled' / 'WILAYA ALGER FTR TRANSACTIONS FINAL 2025-2026.csv'

with GEO_PATH.open(encoding='utf-8') as fh:
    geo = json.load(fh)

geo_names = set()
for feature in geo.get('features', []):
    props = feature.get('properties', {})
    name = props.get('shapeName')
    if name:
        geo_names.add(normalize(name))

print(f'GeoJSON communes: {len(geo_names)}')

with CSV_PATH.open(encoding='utf-8', newline='') as fh:
    reader = csv.DictReader(fh)
    csv_communes = set()
    for row in reader:
        commune = row.get('commune', '').strip()
        if commune and commune.lower() != 'unknown':
            csv_communes.add(normalize(commune))

print(f'CSV communes (Alger): {len(csv_communes)}')
print('\nAlger communes from CSV:')
for c in sorted(csv_communes)[:30]:
    match = 'YES' if c in geo_names else 'NO '
    print(f'  [{match}] {c}')
