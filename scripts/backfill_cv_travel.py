#!/usr/bin/env python3
"""Merge reviewed CV trip groups without overwriting explicit itineraries."""
import copy
import json
from pathlib import Path

ORIGIN_PERIODS = [
    {"start": "2022-07-01", "end": "2023-06-30", "origin": "SFO"},
    {"start": "2023-07-01", "end": "2023-12-31", "origin": "BWI"},
    {"start": "2024-01-01", "origin": "IAD"},
]

def merge_ledger(ledger, additions):
    ledger = copy.deepcopy(ledger)
    ledger.setdefault('originPeriods', ORIGIN_PERIODS)
    ledger['originPolicyNote'] = ('Estimated home airports authorized by the user: SFO for AY 2022-2023, BWI July-December 2023, IAD from January 2024. Academic-year boundaries use July 1-June 30. Explicit origins/segments/cabins take priority; flight routes and attendance are not verified by this estimate.')
    ledger['coverageNote'] = ('Estimated flight footprint for mapped CV speaking appearances from July 2022 onward, plus existing documented website trips. Multiple sessions at one meeting share one estimated trip. Virtual/local appearances and unresolved entries are excluded, not assigned zero emissions. See data/cv-travel-audit.json; this is not a complete career travel inventory.')
    ledger['cvBackfillSource'] = 'data/cv-travel-audit.json'
    existing = ledger.setdefault('trips', [])
    added = 0
    for source in additions:
        trip = next((t for t in existing if t.get('id') == source['id']), None)
        if trip is None:
            trip = next((t for t in existing if t.get('date') == source.get('date') and
                t.get('destination') == source.get('destination') and t.get('mode', 'flight') == 'flight'), None)
        if trip is None:
            existing.append(copy.deepcopy(source))
            added += 1
            continue
        for key, value in source.items():
            if key == 'cvReferences':
                trip[key] = list(dict.fromkeys(trip.get(key, []) + value))
            else:
                trip.setdefault(key, copy.deepcopy(value))
        if source['id'] == 'sydney-speaking' and 'Exact date and connection airports are not stored' in trip.get('assumption', ''):
            trip['assumption'] = source['assumption']
    ids = [t['id'] for t in existing]
    if len(ids) != len(set(ids)):
        raise ValueError('Duplicate trip IDs; resolve before backfilling.')
    return ledger, added


def main():
    root = Path(__file__).resolve().parents[1]
    path = root / 'data/travel-emissions.json'
    ledger = json.loads(path.read_text(encoding='utf-8'))
    plan = json.loads((root / 'data/cv-travel-backfill.json').read_text(encoding='utf-8'))
    merged, added = merge_ledger(ledger, plan['trips'])
    path.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'CV backfill: {added} added; {len(merged["trips"])} total ledger records.')

if __name__ == '__main__':
    main()
