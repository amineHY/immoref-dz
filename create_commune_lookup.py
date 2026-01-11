from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Optional, Tuple

# Create a commune-wilaya lookup CSV with geolocation data.
# Input: algeria-communes.geojson, algeria-provinces.geojson
# Output: vis/public/data/commune-lookup.csv with columns:
#   commune_id, commune_name, wilaya_code, wilaya_name, latitude, longitude

ROOT = Path(__file__).resolve().parent
COMMUNE_GEO = ROOT / "vis" / "public" / "algeria-communes.geojson"
WILAYA_GEO = ROOT / "vis" / "public" / "algeria-provinces.geojson"
OUTPUT_CSV = ROOT / "vis" / "public" / "data" / "commune-lookup.csv"


def polygon_centroid(coordinates: list) -> Tuple[float, float]:
    """Calculate centroid of a polygon (simple average of vertices)."""
    # Handle Polygon and MultiPolygon
    if not coordinates:
        return (0.0, 0.0)
    
    # For Polygon, coordinates[0] is the outer ring
    # Need to check if we have the right level of nesting
    ring = coordinates[0] if coordinates and isinstance(coordinates[0], list) else coordinates
    
    # Flatten if necessary (handle both Polygon and MultiPolygon)
    if ring and isinstance(ring[0], list) and len(ring[0]) > 0 and isinstance(ring[0][0], list):
        # MultiPolygon case or extra nesting - take first polygon's first ring
        ring = ring[0]
    
    total_x = 0.0
    total_y = 0.0
    count = 0
    
    for point in ring:
        if isinstance(point, (list, tuple)) and len(point) >= 2:
            # Ensure we have numeric coordinates
            if isinstance(point[0], (int, float)) and isinstance(point[1], (int, float)):
                total_x += point[0]
                total_y += point[1]
                count += 1
    
    if count == 0:
        return (0.0, 0.0)
    
    return (total_x / count, total_y / count)


def point_in_polygon(point: Tuple[float, float], polygon_coords: list) -> bool:
    """Ray casting algorithm to check if point is inside polygon."""
    x, y = point
    ring = polygon_coords[0] if isinstance(polygon_coords[0], list) else polygon_coords
    
    n = len(ring)
    inside = False
    
    p1x, p1y = ring[0][0], ring[0][1]
    for i in range(1, n + 1):
        p2x, p2y = ring[i % n][0], ring[i % n][1]
        if y > min(p1y, p2y):
            if y <= max(p1y, p2y):
                if x <= max(p1x, p2x):
                    if p1y != p2y:
                        xinters = (y - p1y) * (p2x - p1x) / (p2y - p1y) + p1x
                    if p1x == p2x or x <= xinters:
                        inside = not inside
        p1x, p1y = p2x, p2y
    
    return inside


def find_containing_wilaya(
    centroid: Tuple[float, float],
    wilaya_features: list
) -> Optional[Tuple[str, str]]:
    """Find which wilaya contains the given point."""
    for feature in wilaya_features:
        geom = feature.get("geometry", {})
        geom_type = geom.get("type")
        coords = geom.get("coordinates", [])
        
        if geom_type == "Polygon":
            if point_in_polygon(centroid, coords):
                props = feature.get("properties", {})
                return (props.get("id", ""), props.get("name", ""))
        elif geom_type == "MultiPolygon":
            for polygon in coords:
                if point_in_polygon(centroid, polygon):
                    props = feature.get("properties", {})
                    return (props.get("id", ""), props.get("name", ""))
    
    return None


def main() -> None:
    # Load GeoJSON files
    with COMMUNE_GEO.open(encoding="utf-8") as fh:
        commune_geo = json.load(fh)
    
    with WILAYA_GEO.open(encoding="utf-8") as fh:
        wilaya_geo = json.load(fh)
    
    wilaya_features = wilaya_geo.get("features", [])
    
    # Process communes
    records = []
    unmatched = 0
    
    for feature in commune_geo.get("features", []):
        props = feature.get("properties", {})
        geom = feature.get("geometry", {})
        
        commune_id = props.get("shapeID", "")
        commune_name = props.get("shapeName", "")
        
        if not commune_id or not commune_name:
            continue
        
        # Calculate centroid
        coords = geom.get("coordinates", [])
        if not coords:
            continue
        
        centroid = polygon_centroid(coords)
        lon, lat = centroid
        
        # Find containing wilaya
        wilaya_match = find_containing_wilaya(centroid, wilaya_features)
        
        if wilaya_match:
            wilaya_code, wilaya_name = wilaya_match
            records.append({
                "commune_id": commune_id,
                "commune_name": commune_name,
                "wilaya_code": wilaya_code,
                "wilaya_name": wilaya_name,
                "latitude": f"{lat:.6f}",
                "longitude": f"{lon:.6f}",
            })
        else:
            unmatched += 1
            # Still add the record but with empty wilaya info
            records.append({
                "commune_id": commune_id,
                "commune_name": commune_name,
                "wilaya_code": "",
                "wilaya_name": "",
                "latitude": f"{lat:.6f}",
                "longitude": f"{lon:.6f}",
            })
    
    # Write output CSV
    OUTPUT_CSV.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_CSV.open("w", encoding="utf-8", newline="") as fh:
        fieldnames = [
            "commune_id",
            "commune_name",
            "wilaya_code",
            "wilaya_name",
            "latitude",
            "longitude",
        ]
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(records)
    
    print(f"✓ Wrote {len(records)} commune records to {OUTPUT_CSV}")
    if unmatched > 0:
        print(f"⚠ {unmatched} communes could not be matched to a wilaya")


if __name__ == "__main__":
    main()
