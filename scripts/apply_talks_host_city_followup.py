#!/usr/bin/env python3
"""Add Madrid and virtual-host pins after the December CV reconciliation."""
import argparse
import copy
import importlib.util
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVENTS = ROOT / 'data/events.json'
AUDIT = ROOT / 'data/talks-cv-audit-2026-12.json'
JS = ROOT / 'assets/site.js'
VERSION = 'madrid-virtual-hosts-v1'
COORDS = {
    'Madrid, Spain': (40.4168, -3.7038),
    'Atlanta, GA': (33.7490, -84.3880),
    'New York, NY': (40.7128, -74.0060),
    'Madison, WI': (43.0731, -89.4012),
    'San Diego, CA': (32.7157, -117.1611),
    'Chicago, IL': (41.8781, -87.6298),
    'Pleasanton, CA': (37.6624, -121.8747),
    'Lexington, KY': (38.0406, -84.5037),
    'Boston, MA': (42.3601, -71.0589),
    'Cambridge, United Kingdom': (52.2053, 0.1218),
    # Approximate village pin, not a venue or travel waypoint.
    # https://mapcarta.com/35058712 (OpenStreetMap village node 9342536881)
    'Kyabirwa, Uganda': (0.48753, 33.15732),
}


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('Unexpected speaking-map source; no files written. Missing/nonunique anchor: ' + old[:100])
    return text.replace(old, new, 1)


def patch_js(js):
    if '// Virtual host cities: separate geographic reach from travel.' in js:
        return js
    # This block is supplied by the preceding CV update script.
    js = replace_once(js,
        "        if (/virtual/i.test(event.location || '') || event.lat == null || event.lng == null) continue;",
        "        // Virtual host cities: separate geographic reach from travel.\n"
        "        if (event.lat == null || event.lng == null) continue;")
    js = replace_once(js,
        "        point.talkCount = Number(point.talkCount || 0) + 1;",
        "        point.talkCount = Number(point.talkCount || 0) + 1;\n"
        "        if (event.delivery === 'virtual' || /virtual/i.test(event.location || '')) {\n"
        "          point.virtualTalkCount = Number(point.virtualTalkCount || 0) + 1;\n"
        "        }")
    js = replace_once(js,
        "    const historicalCountsByKey = new Map();",
        "    const historicalCountsByKey = new Map();\n    const historicalVirtualCountsByKey = new Map();")
    js = replace_once(js,
        "      historicalCountsByKey.set(coordinateKey(y, x), Number(p.talkCount || p.count || 0) || 0);",
        "      historicalCountsByKey.set(coordinateKey(y, x), Number(p.talkCount || p.count || 0) || 0);\n"
        "      historicalVirtualCountsByKey.set(coordinateKey(y, x), Number(p.virtualTalkCount || 0));")
    # Both the all-view and past-view historical points must carry modality counts.
    anchor = "        talkCount: Number(p.talkCount || p.count || 0) || 0\n"
    js = replace_once(js, anchor,
        "        virtualTalkCount: Number(p.virtualTalkCount || 0),\n" + anchor)
    js = replace_once(js,
        "        talkCount: historicalCount\n",
        "        virtualTalkCount: Number(p.virtualTalkCount || 0),\n        talkCount: historicalCount\n")
    js = replace_once(js,
        "        priorTalkCount: historicalCountsByKey.get(key) || 0",
        "        priorVirtualTalkCount: historicalVirtualCountsByKey.get(key) || 0,\n"
        "        priorTalkCount: historicalCountsByKey.get(key) || 0")
    # Upcoming conference names identify virtual delivery, even for a mixed host city.
    js = replace_once(js,
        "      const conference = e.conference || e.event || e.title || 'Upcoming appearance';",
        "      const conferenceName = e.conference || e.event || e.title || 'Upcoming appearance';\n"
        "      const virtual = e.delivery === 'virtual' || /virtual/i.test(e.location || '');\n"
        "      const conference = conferenceName + (virtual ? ' (virtual)' : '');")
    js = replace_once(js,
        "          : '';\n        const locationLine = p.label",
        "          : '';\n"
        "        const priorVirtualLabel = Number(p.priorVirtualTalkCount) > 0\n"
        "          ? `; ${p.priorVirtualTalkCount} of those (virtual)` : '';\n"
        "        const locationLine = p.label")
    js = replace_once(js,
        '${cityTalkLabel}${priorLabel}</span>',
        '${cityTalkLabel}${priorLabel}${priorVirtualLabel}</span>')
    js = replace_once(js,
        "        body = `<strong>${esc(p.label)}${historicalCount}</strong>`;",
        "        const virtualCount = Number(p.virtualTalkCount || 0);\n"
        "        const inPersonCount = Math.max(0, Number(p.talkCount || 0) - virtualCount);\n"
        "        const deliveryLabel = virtualCount > 0\n"
        "          ? (inPersonCount > 0\n"
        "              ? `<br>${inPersonCount} in-person; ${virtualCount} (virtual)`\n"
        "              : ' (virtual)') : '';\n"
        "        body = `<strong>${esc(p.label)}${historicalCount}</strong>${deliveryLabel}`;")
    return js


def transform(data, audit, js):
    data, audit = copy.deepcopy(data), copy.deepcopy(audit)
    if data.get('talksCvSnapshot') != '2026-12-04':
        raise ValueError('Run apply_talks_cv_update_2026_12.py first. No files written.')
    if data.get('talksHostCityFollowup') != VERSION:
        counts = Counter()
        scope = {}
        for record in audit['records']:
            if record['scope'] == 'international' and record['cvItem'] in (21, 22):
                record['location'] = 'Madrid, Spain'
                record['locationSource'] = 'Host city confirmed by site owner in follow-up.'
            host = record.get('hostLocation')
            if record['includedInCompletedSnapshot'] and record['delivery'] == 'virtual' and host in COORDS:
                counts[host] += 1
                scope[host] = record['scope']
        locations = {p['label']: p for p in data['speakingLocations']}
        for host, count in counts.items():
            if host not in locations:
                lat, lng = COORDS[host]
                locations[host] = dict(label=host, lat=lat, lng=lng, scope=scope[host], talkCount=0)
            point = locations[host]
            point['talkCount'] = int(point.get('talkCount', 0)) + count
            point['virtualTalkCount'] = count
        data['speakingLocations'] = list(locations.values())
        data['talksHostCityFollowup'] = VERSION
    madrid = [e for e in data['events'] if e.get('id', '').startswith('ht-medica-2027-01-29-')]
    if len(madrid) != 2:
        raise ValueError('Expected two HT Medica events; no files written.')
    for event in madrid:
        event.update(location='Madrid, Spain', conferenceLocation='Madrid, Spain',
                     lat=40.4168, lng=-3.7038, locationPrecision='city',
                     locationSource='Host city confirmed by site owner in follow-up.', delivery='in-person')
    emory = [e for e in data['events'] if e.get('id') == 'emory-informatics-2027-01-13']
    if len(emory) != 1:
        raise ValueError('Expected one Emory event; no files written.')
    emory[0].update(location='Atlanta, GA (virtual)', conferenceLocation='Atlanta, GA (virtual)',
                    hostLocation='Atlanta, GA', lat=33.7490, lng=-84.3880, delivery='virtual')
    audit['notes'] = [n for n in audit['notes'] if not (
        n.startswith('Explicitly virtual') or n.startswith('Spain is country-only'))]
    for note in [
        'Virtual presentations count as talks and are pinned to documented host cities, labeled (virtual); these are not travel destinations.',
        'HT Medica host city Madrid, Spain was confirmed by the site owner after the CV audit.',
        'Virtual events with no documented host city, or only a regional label such as European Union, remain unpinned.',
    ]:
        if note not in audit['notes']:
            audit['notes'].append(note)
    data['speakingMapInterpretation'] = 'Host cities for in-person and virtual appearances; virtual hosting does not imply travel.'
    return data, audit, patch_js(js)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    data = json.loads(EVENTS.read_text(encoding='utf-8'))
    audit = json.loads(AUDIT.read_text(encoding='utf-8'))
    js = JS.read_text(encoding='utf-8')
    # Prepare prior reconciliation in memory if not yet run; no partial writes.
    if data.get('talksCvSnapshot') != '2026-12-04':
        prior = ROOT / 'scripts/apply_talks_cv_update_2026_12.py'
        if not prior.exists():
            raise ValueError('Apply the preceding personal-site-talks-cv-dec2026.patch first.')
        spec = importlib.util.spec_from_file_location('talks_cv_prior', prior)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        data = module.updated_payload(data, audit)
        anchor = '  async function renderSpeakingMap(data, upcoming) {\n'
        if module.MARKER not in js:
            js = replace_once(js, anchor, anchor + module.MAP_INSERT)
    data, audit, js = transform(data, audit, js)
    print('Madrid: two HT Medica sessions; Emory: Atlanta, GA (virtual).')
    print('Historical host-city pins restored with (virtual) modality labels.')
    print('Talk totals unchanged; no travel-emissions records or factors modified.')
    if args.check:
        print('CHECK PASSED; no files written.')
        return
    for path, content in [(EVENTS, json.dumps(data, ensure_ascii=False, indent=2)+'\n'),
                          (AUDIT, json.dumps(audit, ensure_ascii=False, indent=2)+'\n'), (JS, js)]:
        if path.read_text(encoding='utf-8') != content:
            path.write_text(content, encoding='utf-8')
    print('Updated data/events.json, CV audit JSON, and assets/site.js (idempotent).')


if __name__ == '__main__':
    main()
