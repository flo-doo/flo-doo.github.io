#!/usr/bin/env python3
"""Reconcile the speaking data with the supplied CV. Offline; preserves unrelated fields."""
import argparse
import copy
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STAMP = '2026-12-04'
EVENTS = ROOT / 'data/events.json'
JS = ROOT / 'assets/site.js'
AUDIT = ROOT / 'data/talks-cv-audit-2026-12.json'
MARKER = '// CV speaking-map snapshot: roll completed events forward without double counting.'

# Approximate city-centre display coordinates, not venue geocodes or travel routes.
EXTRA_COORDS = {
    'Philadelphia, PA': (39.9526, -75.1652),
    'Arlington, VA': (38.8816, -77.0910),
    'Portland, OR': (45.5152, -122.6784),
    'Silver Spring, MD': (38.9907, -77.0261),
    'National Harbor, MD': (38.7826, -77.0164),
    'Burlington, VT': (44.4759, -73.2121),
    'Providence, RI': (41.8240, -71.4128),
}

MAP_INSERT = '''
    // CV speaking-map snapshot: roll completed events forward without double counting.
    if (data.speakingLocationsAsOf) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const locations = (data.speakingLocations || []).map(p => ({...p}));
      const keyFor = (lat, lng) => `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
      const byKey = new Map(locations.map(p => [keyFor(p.lat, p.lng), p]));
      for (const event of data.events || []) {
        if (event.date <= data.speakingLocationsAsOf || eventDateEnd(event.date) >= today) continue;
        if (/virtual/i.test(event.location || '') || event.lat == null || event.lng == null) continue;
        const lat = Number(event.lat), lng = Number(event.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const key = keyFor(lat, lng);
        if (!byKey.has(key)) {
          const point = {label: event.conferenceLocation || event.location, lat, lng,
            scope: event.scope, talkCount: 0};
          byKey.set(key, point);
          locations.push(point);
        }
        const point = byKey.get(key);
        point.talkCount = Number(point.talkCount || 0) + 1;
      }
      data = {...data, speakingLocations: locations};
    }
'''


def require_one(events, predicate, description):
    found = [e for e in events if predicate(e)]
    if len(found) != 1:
        raise ValueError(f'Expected exactly one {description}; found {len(found)}. No files written.')
    return found[0]


def updated_payload(data, audit):
    data = copy.deepcopy(data)
    if data.get('talksCvSnapshot') == STAMP:
        return data
    if data.get('baseline', {}).get('asOf') != '2026-09-19':
        raise ValueError('Unexpected baseline date. Review before applying; no files written.')
    events = data['events']
    vermont = require_one(events, lambda e: e.get('date') == '2026-11-06'
                          and e.get('event') == 'University of Vermont', 'Vermont event')
    original = copy.deepcopy(vermont)
    vermont.update(title='Upskill or Deskill? Practical Cases for the AI-Era Radiologist.',
                   type='Visiting Professor Grand Rounds', cvReference='National 87')
    for title, kind, ref in [
        ('GI/GU Radiology Jeopardy.', 'Visiting Professor Lecture', 'National 88'),
        ('Real-World AI: Practical Tools Across the Radiology Workflow.',
         'Visiting Professor Grand Rounds', 'National 89'),
    ]:
        e = copy.deepcopy(original)
        e.update(title=title, type=kind, cvReference=ref)
        events.append(e)
    rad = require_one(events, lambda e: e.get('id') == 'radequal-webinar-2026-12-15', 'RadEqual event')
    rad['event'] = rad['conference'] = 'Intelerad–RadEqual Webinar'
    rad['cvReference'] = 'National 92'
    events.append({
        'id': 'emory-informatics-2027-01-13', 'date': '2027-01-13',
        'displayDate': 'Jan 13, 2027', 'event': 'Emory University',
        'conference': 'Emory University', 'title': 'Invited Informatics Lecture',
        'note': 'Radiology Residency Informatics Track · Department of Radiology',
        'location': 'Virtual', 'scope': 'national', 'cvReference': 'National 93',
    })
    for index, title in enumerate([
        'AI in Hepatobiliary and Pancreatic Imaging: What Is Ready for Clinical Practice?',
        'Trustworthy AI in Abdominal Imaging: From Generative and Multimodal Models to Clinical Implementation.',
    ], 21):
        events.append({
            'id': f'ht-medica-2027-01-29-{index}', 'date': '2027-01-29',
            'displayDate': 'Jan 29, 2027', 'event': 'Advanced Abdominal Imaging Course',
            'conference': 'HT Medica · Advanced Abdominal Imaging Course',
            'title': title, 'location': 'Spain', 'scope': 'international',
            'cvReference': f'International {index}',
            'locationPrecision': 'country',
        })
    events.sort(key=lambda e: e['date'])
    # Keep existing scope totals and baseline so later appearances continue to accrue.
    # The two added Vermont sessions raise the rendered national count from 89 to 91.
    baseline = data['baseline']
    for scope, expected in audit['completedCounts'].items():
        observed = baseline['counts'][scope] + sum(
            e.get('scope') == scope and baseline['asOf'] < e['date'] < STAMP for e in events)
        if observed != expected:
            raise ValueError(f'{scope} total is {observed}, expected {expected}; no files written.')
    # Rebuild only national/international historical pins; retain local map counts.
    coords = {p['label']: (p['lat'], p['lng']) for p in data['speakingLocations']}
    coords.update({e['location']: (e['lat'], e['lng']) for e in events
                   if e.get('lat') is not None and e.get('lng') is not None})
    coords.update(EXTRA_COORDS)
    local = {p['label']: copy.deepcopy(p) for p in data['speakingLocations'] if p.get('scope') == 'local'}
    counts = Counter(r['location'] for r in audit['records']
                     if r['includedInCompletedSnapshot'] and r['delivery'] == 'in-person')
    scopes = {r['location']: r['scope'] for r in audit['records'] if r['delivery'] == 'in-person'}
    for label, count in counts.items():
        if label not in coords:
            raise ValueError(f'No existing or curated city-centre coordinates for {label}')
        if label in local:
            local[label]['talkCount'] = int(local[label].get('talkCount', 0)) + count
            local[label]['scopes'] = ['local', scopes[label]]
        else:
            lat, lng = coords[label]
            local[label] = dict(label=label, lat=lat, lng=lng, scope=scopes[label], talkCount=count)
    data['speakingLocations'] = list(local.values())
    data['speakingLocationsAsOf'] = STAMP
    data['talksCvSnapshot'] = STAMP
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Validate and preview without writing')
    args = parser.parse_args()
    data = json.loads(EVENTS.read_text(encoding='utf-8'))
    audit = json.loads(AUDIT.read_text(encoding='utf-8'))
    js = JS.read_text(encoding='utf-8')
    updated = updated_payload(data, audit)
    anchor = "  async function renderSpeakingMap(data, upcoming) {\n"
    if MARKER not in js:
        if js.count(anchor) != 1:
            raise ValueError('Speaking-map function changed; no files written.')
        js = js.replace(anchor, anchor + MAP_INSERT, 1)
    out = json.dumps(updated, ensure_ascii=False, indent=2) + '\n'
    print(f"CV audit: {len(audit['records'])} national/international entries")
    print('Completed as of 2026-12-04: 91 national, 20 international; local totals unchanged')
    print('Vermont: 3 sessions; Emory: virtual; HT Medica: 2 Spain sessions, no invented city')
    print('Virtual-only host locations excluded from physical speaking-map pins')
    print('Local talk records, publication pipeline, and travel-emissions data preserved')
    if args.check:
        print('CHECK PASSED; no files written')
    else:
        if EVENTS.read_text(encoding='utf-8') != out:
            EVENTS.write_text(out, encoding='utf-8')
        if JS.read_text(encoding='utf-8') != js:
            JS.write_text(js, encoding='utf-8')
        print('Updated data/events.json and assets/site.js (idempotent)')


if __name__ == '__main__':
    main()
