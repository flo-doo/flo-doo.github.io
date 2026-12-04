#!/usr/bin/env python3
"""Apply the user-confirmed HT Medica host city after the December CV update."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    events_path = ROOT / 'data/events.json'
    audit_path = ROOT / 'data/talks-cv-audit-2026-12.json'
    data = json.loads(events_path.read_text(encoding='utf-8'))
    audit = json.loads(audit_path.read_text(encoding='utf-8'))
    targets = [e for e in data['events']
               if e.get('id') in {'ht-medica-2027-01-29-21', 'ht-medica-2027-01-29-22'}]
    if len(targets) != 2:
        raise ValueError('Run apply_talks_cv_update_2026_12.py first; expected two HT Medica talks. No files written.')
    records = [r for r in audit['records']
               if r.get('scope') == 'international' and r.get('cvItem') in (21, 22)]
    if len(records) != 2:
        raise ValueError('Expected two HT Medica audit records. No files written.')
    for event in targets:
        event.update(location='Madrid, Spain', locationPrecision='city',
                     lat=40.4168, lng=-3.7038,
                     locationSource='Host city confirmed by user')
    for record in records:
        record.update(location='Madrid, Spain', hostLocation='Madrid, Spain',
                      locationSource='Host city confirmed by user; CV specifies Spain only')
    audit['notes'] = [n for n in audit.get('notes', [])
                      if n != 'Spain is country-only in the CV; no city or travel itinerary inferred.']
    note = 'HT Medica host city is Madrid, Spain, confirmed by user; original CV wording retained in sourceText.'
    if note not in audit['notes']:
        audit['notes'].append(note)
    if args.check:
        print('CHECK PASSED: two HT Medica talks will use Madrid, Spain; no files written.')
        return
    for path, payload in [(events_path, data), (audit_path, audit)]:
        rendered = json.dumps(payload, ensure_ascii=False, indent=2) + '\n'
        if path.read_text(encoding='utf-8') != rendered:
            path.write_text(rendered, encoding='utf-8')
    print('Updated both HT Medica talks to Madrid, Spain (approximate city-centre map pin).')
    print('No travel itineraries or emissions records changed.')


if __name__ == '__main__':
    main()
