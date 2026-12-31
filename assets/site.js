(() => {
  const root = document.documentElement;
  const toggle = document.querySelector('[data-theme-toggle]');
  let speakingMap = null;
  let speakingMarkerLayer = null;

  function themeText() {
    if (!toggle) return;
    toggle.textContent = root.dataset.theme === 'light' ? 'View in dark mode' : 'View in light mode';
  }

  function cssVar(name) {
    return getComputedStyle(root).getPropertyValue(name).trim();
  }

  function updateMapTheme() {
    if (speakingMap) window.setTimeout(() => speakingMap.invalidateSize(), 40);
  }

  themeText();
  toggle?.addEventListener('click', () => {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    try { localStorage.setItem('florence-doo-theme', next); } catch (_) {}
    themeText();
    updateMapTheme();
  });

  document.querySelectorAll('#year').forEach(el => { el.textContent = new Date().getFullYear(); });

  // Keep the navigation available while scrolling. Measure its real height so
  // wrapped mobile navigation never obscures the section it jumps to.
  const siteHeader = document.querySelector('.site-header');
  const syncHeaderHeight = () => {
    if (!siteHeader) return;
    document.documentElement.style.setProperty('--header-h', `${Math.ceil(siteHeader.getBoundingClientRect().height)}px`);
  };
  syncHeaderHeight();
  window.addEventListener('resize', syncHeaderHeight, {passive: true});
  if (siteHeader && 'ResizeObserver' in window) {
    new ResizeObserver(syncHeaderHeight).observe(siteHeader);
  }

  // Header dropdowns: hover on pointer devices, click/tap to pin open, click again to close.
  // An explicit second click wins over hover so the menu can always be minimized.
  const navDropdowns = [...document.querySelectorAll('.nav-dropdown')];
  const closeNavDropdown = new Map();
  navDropdowns.forEach(dropdown => {
    const toggleButton = dropdown.querySelector('.nav-dropdown-toggle');
    const menu = dropdown.querySelector('.nav-menu');
    if (!toggleButton || !menu) return;

    let closeTimer = null;
    let pinnedOpen = false;
    let suppressHover = false;

    const syncExpanded = () => {
      const open = pinnedOpen || dropdown.classList.contains('is-hover-open');
      dropdown.classList.toggle('is-open', pinnedOpen);
      toggleButton.setAttribute('aria-expanded', String(open));
    };

    const close = ({ suppress = false } = {}) => {
      if (closeTimer) { window.clearTimeout(closeTimer); closeTimer = null; }
      pinnedOpen = false;
      suppressHover = suppress;
      dropdown.classList.remove('is-open', 'is-hover-open');
      toggleButton.setAttribute('aria-expanded', 'false');
    };

    closeNavDropdown.set(dropdown, close);

    const scheduleHoverClose = () => {
      if (closeTimer) window.clearTimeout(closeTimer);
      closeTimer = window.setTimeout(() => {
        dropdown.classList.remove('is-hover-open');
        suppressHover = false;
        syncExpanded();
      }, 220);
    };

    toggleButton.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();

      if (pinnedOpen) {
        close({suppress: true});
        return;
      }

      // If the menu is only visible because of hover, the first click pins it.
      pinnedOpen = true;
      suppressHover = false;
      dropdown.classList.remove('is-hover-open');
      navDropdowns.forEach(other => {
        if (other === dropdown) return;
        closeNavDropdown.get(other)?.();
      });
      syncExpanded();
    });

    dropdown.addEventListener('mouseenter', () => {
      if (suppressHover || pinnedOpen) return;
      if (closeTimer) { window.clearTimeout(closeTimer); closeTimer = null; }
      dropdown.classList.add('is-hover-open');
      syncExpanded();
    });
    dropdown.addEventListener('mouseleave', () => {
      suppressHover = false;
      if (!pinnedOpen) scheduleHoverClose();
    });

    // Keep a pinned menu open while tabbing through it; close after focus leaves.
    dropdown.addEventListener('focusout', event => {
      if (!dropdown.contains(event.relatedTarget) && !pinnedOpen) close();
    });

    menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => close()));

    toggleButton.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        close();
        toggleButton.focus();
      }
    });
  });

  document.addEventListener('click', event => {
    navDropdowns.forEach(dropdown => {
      if (dropdown.contains(event.target)) return;
      closeNavDropdown.get(dropdown)?.();
    });
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    navDropdowns.forEach(dropdown => closeNavDropdown.get(dropdown)?.());
  });

  const esc = (s = '') => String(s).replace(/[&<>'"]/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[c]));

  async function loadJSON(path) {
    const r = await fetch(path);
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    return r.json();
  }

  function eventDateEnd(date) {
    return new Date(`${date}T23:59:59`);
  }

  const isSpeakingEvent = e => e.countsAsTalk !== false && !/poster/i.test(e.type || '');
  const hasPhysicalLocation = e => !/virtual/i.test(e.location || '') &&
    e.lat != null && e.lng != null &&
    String(e.lat).trim() !== '' && String(e.lng).trim() !== '' &&
    Number.isFinite(Number(e.lat)) && Number.isFinite(Number(e.lng)) &&
    Math.abs(Number(e.lat)) <= 90 && Math.abs(Number(e.lng)) <= 180;
  const eventEnd = e => eventDateEnd(e.endDate || e.date);
  const compareEvents = (a, b) => a.date.localeCompare(b.date) ||
    (a.startTime || '').localeCompare(b.startTime || '');

  async function renderSpeakingMap(data, upcoming) {

    // CV speaking-map snapshot: roll completed events forward without double counting.
    if (data.speakingLocationsAsOf) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const locations = (data.speakingLocations || []).map(p => ({...p}));
      const keyFor = (lat, lng) => `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
      const byKey = new Map(locations.map(p => [keyFor(p.lat, p.lng), p]));
      for (const event of data.events || []) {
        if (!isSpeakingEvent(event) || !hasPhysicalLocation(event)) continue;
        if (event.date <= data.speakingLocationsAsOf || eventEnd(event) >= today) continue;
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
    const el = document.getElementById('speaking-map');
    if (!el) return;
    if (window.florencePerformance) await window.florencePerformance.loadMap();
    if (!window.L) throw new Error('Interactive map library unavailable.');
    el.querySelector('.map-load-state')?.remove();

    if (speakingMap) {
      speakingMap.remove();
      speakingMap = null;
    }

    speakingMap = L.map(el, {
      zoomControl: true,
      scrollWheelZoom: false,
      worldCopyJump: true,
      minZoom: 1,
      maxZoom: 10,
      attributionControl: true
    });

    const mapInstance = speakingMap;
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(speakingMap);
    // Natural Earth is a tile-failure fallback, not a blocking map download.
    tiles.once('tileerror', () => {
      loadJSON('assets/ne_land_lowres.geojson').then(land => {
        if (speakingMap !== mapInstance) return;
        L.geoJSON(land, {interactive: false, style: {
          color: cssVar('--rule'), weight: 0.7, opacity: 0.45,
          fillColor: cssVar('--muted'), fillOpacity: 0.14
        }}).addTo(mapInstance);
      }).catch(() => {});
    });

    const points = [];
    const coordinateKey = (lat, lng) => `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
    const upcomingByLocation = new Map();

    upcoming.forEach(e => {
      if (!isSpeakingEvent(e) || !hasPhysicalLocation(e)) return;
      const y = Number(e.lat), x = Number(e.lng);
      if (!Number.isFinite(y) || !Number.isFinite(x)) return;
      const key = coordinateKey(y, x);
      if (!upcomingByLocation.has(key)) {
        upcomingByLocation.set(key, {
          lat: y,
          lng: x,
          location: e.conferenceLocation || e.location || '',
          scope: e.scope,
          conferences: new Map(),
          talkCount: 0
        });
      }
      const group = upcomingByLocation.get(key);
      group.talkCount += 1;
      const conference = e.conference || e.event || e.title || 'Upcoming appearance';
      const current = group.conferences.get(conference) || {name: conference, count: 0};
      current.count += 1;
      group.conferences.set(conference, current);
      if (!group.location && (e.conferenceLocation || e.location)) group.location = e.conferenceLocation || e.location;
    });

    const upcomingKeys = new Set(upcomingByLocation.keys());
    const historicalSeen = new Set();
    const historicalCountsByKey = new Map();

    (data.speakingLocations || []).forEach(p => {
      const y = Number(p.lat), x = Number(p.lng);
      if (!Number.isFinite(y) || !Number.isFinite(x)) return;
      historicalCountsByKey.set(coordinateKey(y, x), Number(p.talkCount || p.count || 0) || 0);
    });

    (data.speakingLocations || []).forEach(p => {
      const y = Number(p.lat), x = Number(p.lng);
      if (!Number.isFinite(y) || !Number.isFinite(x)) return;
      const key = coordinateKey(y, x);
      if (historicalSeen.has(key) || upcomingKeys.has(key)) return;
      historicalSeen.add(key);
      points.push({
        lat: y,
        lng: x,
        label: p.label,
        scope: p.scope,
        upcoming: false,
        conferences: [],
        talkCount: Number(p.talkCount || p.count || 0) || 0
      });
    });

    upcomingByLocation.forEach(group => {
      const key = coordinateKey(group.lat, group.lng);
      points.push({
        lat: group.lat,
        lng: group.lng,
        label: group.location,
        scope: group.scope,
        upcoming: true,
        conferences: Array.from(group.conferences.values()),
        talkCount: group.talkCount,
        priorTalkCount: historicalCountsByKey.get(key) || 0
      });
    });

    const dotIcon = (upcomingFlag, talkCount = 0) => {
      const showCount = upcomingFlag && Number(talkCount) > 1;
      const size = showCount ? 24 : (upcomingFlag ? 16 : 10);
      const countText = showCount ? `<span class="speaking-dot-count">${talkCount}</span>` : '';
      return L.divIcon({
        className: 'speaking-dot-wrap',
        html: `<span class="speaking-dot${upcomingFlag ? ' speaking-dot--upcoming' : ''}${showCount ? ' speaking-dot--has-count' : ''}">${countText}</span>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
      });
    };

    const markerFor = p => {
      const marker = L.marker([p.lat, p.lng], {icon: dotIcon(p.upcoming, p.talkCount), keyboard: true});
      let body;
      if (p.upcoming && p.conferences?.length) {
        const conferenceLines = p.conferences.map(c => {
          const talkLabel = c.count === 1 ? '1 talk' : `${c.count} talks`;
          return `<strong>${esc(c.name)}</strong> <span class="map-talk-count">(${talkLabel})</span>`;
        }).join('<br>');
        const cityTalkLabel = p.talkCount === 1 ? '1 talk' : `${p.talkCount} talks`;
        const priorLabel = Number(p.priorTalkCount) > 0
          ? ` · ${p.priorTalkCount === 1 ? '1 prior talk' : `${p.priorTalkCount} prior talks`}`
          : '';
        const locationLine = p.label ? `<br><span class="map-tooltip-location">${esc(p.label)} · ${cityTalkLabel}${priorLabel}</span>` : '';
        body = `${conferenceLines}${locationLine}<br><em>Upcoming</em>`;
      } else {
        const historicalCount = p.talkCount > 0
          ? ` · ${p.talkCount === 1 ? '1 talk' : `${p.talkCount} talks`}`
          : '';
        body = `<strong>${esc(p.label)}${historicalCount}</strong>`;
      }
      marker.bindTooltip(body, {direction: 'top', opacity: 1});
      marker.bindPopup(body);
      return marker;
    };

    const newMarkerLayer = visiblePoints => {
      const clusterAvailable = typeof L.markerClusterGroup === 'function';
      const layer = clusterAvailable
        ? L.markerClusterGroup({
            showCoverageOnHover: false,
            spiderfyOnMaxZoom: true,
            zoomToBoundsOnClick: true,
            maxClusterRadius: 34,
            iconCreateFunction: cluster => L.divIcon({
              html: `<span class="speaking-cluster">${cluster.getChildCount()}</span>`,
              className: 'speaking-cluster-wrap',
              iconSize: [30, 30],
              iconAnchor: [15, 15]
            })
          })
        : L.layerGroup();
      visiblePoints.forEach(p => layer.addLayer(markerFor(p)));
      return layer;
    };

    const upcomingPoints = points.filter(p => p.upcoming);
    const pastSeen = new Set();
    const pastPoints = [];
    (data.speakingLocations || []).forEach(p => {
      const y = Number(p.lat), x = Number(p.lng);
      if (!Number.isFinite(y) || !Number.isFinite(x)) return;
      const key = coordinateKey(y, x);
      if (pastSeen.has(key)) return;
      const historicalCount = Number(p.talkCount || p.count || 0) || 0;
      // Keep prior speaking locations even if there is also an upcoming event there;
      // suppress future-only placeholders that have no historical count.
      if (upcomingKeys.has(key) && historicalCount <= 0) return;
      pastSeen.add(key);
      pastPoints.push({
        lat: y,
        lng: x,
        label: p.label,
        scope: p.scope,
        upcoming: false,
        conferences: [],
        talkCount: historicalCount
      });
    });
    const controls = Array.from(document.querySelectorAll('[data-speaking-map-view]'));
    let activeView = upcomingPoints.length ? 'upcoming' : (pastPoints.length ? 'past' : 'all');

    const syncControls = () => {
      controls.forEach(button => {
        const active = button.dataset.speakingMapView === activeView;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
    };

    const fitVisible = visiblePoints => {
      if (!visiblePoints.length) {
        speakingMap.setView([25, 0], 1.5);
        return;
      }
      if (visiblePoints.length === 1) {
        speakingMap.setView([visiblePoints[0].lat, visiblePoints[0].lng], 5);
        return;
      }
      const bounds = L.latLngBounds(visiblePoints.map(p => [p.lat, p.lng]));
      speakingMap.fitBounds(bounds, {
        padding: [30, 30],
        maxZoom: activeView === 'upcoming' ? 5 : (activeView === 'past' ? 3 : 2)
      });
    };

    const setView = (requested, {fit = true} = {}) => {
      if (requested === 'upcoming' && upcomingPoints.length) activeView = 'upcoming';
      else if (requested === 'past' && pastPoints.length) activeView = 'past';
      else activeView = 'all';
      if (speakingMarkerLayer && speakingMap.hasLayer(speakingMarkerLayer)) {
        speakingMap.removeLayer(speakingMarkerLayer);
      }
      const visiblePoints = activeView === 'upcoming' ? upcomingPoints : (activeView === 'past' ? pastPoints : points);
      speakingMarkerLayer = newMarkerLayer(visiblePoints);
      speakingMarkerLayer.addTo(speakingMap);
      syncControls();
      if (fit) fitVisible(visiblePoints);
    };

    window.florenceSpeakingMapSetView = setView;

    window.florenceSpeakingMapFocus = (lat, lng) => {
      const y = Number(lat), x = Number(lng);
      if (!Number.isFinite(y) || !Number.isFinite(x)) return;
      setView('upcoming', {fit: false});
      const targetZoom = Math.max(speakingMap.getZoom(), 6);
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (reduceMotion) speakingMap.setView([y, x], targetZoom);
      else speakingMap.flyTo([y, x], targetZoom, {duration: 0.65});
    };

    setView(activeView);
    window.setTimeout(() => speakingMap?.invalidateSize(), 180);
  }

  // PERF:LAZY-SPEAKING-MAP
  function prepareSpeakingMap(mapEl, render) {
    if (!mapEl) return () => Promise.resolve(false);
    let pending = null;
    let ready = false;
    const placeholder = document.createElement('div');
    placeholder.className = 'map-load-state';
    const message = document.createElement('p');
    message.textContent = 'Interactive speaking map';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Load map';
    placeholder.append(message, button);
    mapEl.replaceChildren(placeholder);
    const ensure = () => {
      if (ready) return Promise.resolve(true);
      if (pending) return pending;
      button.disabled = true;
      button.textContent = 'Loading map…';
      mapEl.setAttribute('aria-busy', 'true');
      pending = (async () => {
        try {
          await render();
          ready = true;
          return true;
        } catch (error) {
          console.warn('Speaking map unavailable; appearances remain readable.', error);
          if (speakingMap) { speakingMap.remove(); speakingMap = null; }
          speakingMarkerLayer = null;
          window.florenceSpeakingMapFocus = null;
          window.florenceSpeakingMapSetView = null;
          mapEl.replaceChildren(placeholder);
          message.textContent = 'Map unavailable. Listed appearances are still available.';
          button.textContent = 'Retry map';
          button.disabled = false;
          return false;
        } finally {
          mapEl.setAttribute('aria-busy', 'false');
          pending = null;
        }
      })();
      return pending;
    };
    button.addEventListener('click', ensure);
    document.querySelectorAll('[data-speaking-map-view]').forEach(control => {
      control.addEventListener('click', async () => {
        if (await ensure()) window.florenceSpeakingMapSetView?.(control.dataset.speakingMapView || 'all');
      });
    });
    const perf = window.florencePerformance;
    if (!perf?.constrainedNetwork) {
      if (perf?.whenNear) perf.whenNear(mapEl, ensure);
      else ensure();
    }
    return ensure;
  }

  async function renderHomepageEvents() {
    const eventsEl = document.getElementById('upcoming-events');
    const countsEl = document.getElementById('speaking-counts');
    const mapEl = document.getElementById('speaking-map');
    if (!eventsEl && !countsEl && !mapEl) return;

    try {
      const data = await loadJSON('data/events.json');
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const events = (data.events || []).slice().sort(compareEvents);
      const upcoming = events.filter(e => eventEnd(e) >= today);

      if (eventsEl) {
        if (!upcoming.length) {
          eventsEl.innerHTML = '<p class="empty-state">No upcoming public appearances currently listed.</p>';
        } else {

          const groups = [];
          const byName = new Map();
          upcoming.forEach(e => {
            const name = e.conference || e.event || e.title;
            if (!byName.has(name)) {
              const group = {name, url: e.conferenceUrl || '', items: []};
              byName.set(name, group);
              groups.push(group);
            }
            const group = byName.get(name);
            if (!group.url && e.conferenceUrl) group.url = e.conferenceUrl;
            group.items.push(e);
          });

          eventsEl.innerHTML = groups.map(group => {
            const items = group.items.slice().sort(compareEvents);
            const locations = [...new Set(items.map(e => e.conferenceLocation || e.location).filter(Boolean))];
            const groupMeta = locations.map(location => {
              const locatedItem = items.find(e =>
                (e.conferenceLocation || e.location) === location &&
                isSpeakingEvent(e) && hasPhysicalLocation(e)
              );
              if (!locatedItem) return `<span class="event-location-tag">${esc(location)}</span>`;
              return `<button class="event-location-tag event-location-focus" data-map-lat="${Number(locatedItem.lat)}" data-map-lng="${Number(locatedItem.lng)}" type="button">${esc(location)}</button>`;
            }).join('');
            const groupName = group.url
              ? `<a class="event-conference-link" href="${esc(group.url)}" target="_blank" rel="noreferrer">${esc(group.name)} ↗</a>`
              : esc(group.name);

            const normalizeEventLabel = (value = '') => value
              .toLowerCase()
              .replace(/\b20\d{2}\b/g, '')
              .replace(/[^a-z0-9]+/g, ' ')
              .trim();
            const normalizedGroup = normalizeEventLabel(group.name);

            const sessions = items.map(e => {
              const candidateEvent = e.event || '';
              const normalizedEvent = normalizeEventLabel(candidateEvent);
              const duplicateConferenceLabel = normalizedEvent && normalizedGroup &&
                (normalizedEvent === normalizedGroup || normalizedGroup.includes(normalizedEvent) || normalizedEvent.includes(normalizedGroup));
              const eventLabel = candidateEvent && !duplicateConferenceLabel ? candidateEvent : '';
              const details = [
                e.type && eventLabel ? `${e.type} · ${eventLabel}` : (e.type || eventLabel),
                e.note,
                e.time
              ].filter(Boolean).map(esc);
              const titleMarkup = e.url
                ? `<span class="event-title">${esc(e.title)} <span class="event-title-arrow" aria-hidden="true">↗</span></span>`
                : `<span class="event-title">${esc(e.title)}</span>`;
              const inner = `<div class="event-session-date">${esc(e.displayDate || e.date)}</div>` +
                `<div class="event-session-body">${titleMarkup}` +
                (details.length ? `<div class="event-meta">${details.join('<br>')}</div>` : '') +
                `</div>`;
              return e.url
                ? `<a class="event-session" href="${esc(e.url)}" target="_blank" rel="noreferrer">${inner}</a>`
                : `<div class="event-session">${inner}</div>`;
            }).join('');

            return `<section class="event-group"><div class="event-group-head"><div class="event-conference">${groupName}</div><div class="event-group-meta">${groupMeta}</div></div><div class="event-group-sessions">${sessions}</div></section>`;
          }).join('');
        }
      }

      if (countsEl) {
        const baseline = data.baseline || {asOf: '2026-09-19', counts: {local: 0, national: 0, international: 0}};
        const counts = {
          local: Number(baseline.counts?.local || 0),
          national: Number(baseline.counts?.national || 0),
          international: Number(baseline.counts?.international || 0)
        };
        for (const e of events) {
          if (!isSpeakingEvent(e) || !e.scope || !(e.scope in counts)) continue;
          if (e.date > baseline.asOf && eventEnd(e) < today) counts[e.scope] += 1;
        }
        const labels = {local: 'Local', national: 'National', international: 'International'};
        countsEl.innerHTML = ['local', 'national', 'international']
          .map(k => `<div class="speaking-stat"><strong>${counts[k]}</strong><span>${labels[k]}</span></div>`)
          .join('');
      }

      const ensureMap = prepareSpeakingMap(mapEl, () => renderSpeakingMap(data, upcoming));
      eventsEl?.querySelectorAll('.event-location-focus').forEach(button => {
        button.addEventListener('click', async () => {
          if (await ensureMap()) window.florenceSpeakingMapFocus?.(button.dataset.mapLat, button.dataset.mapLng);
        });
      });
    } catch (err) {
      console.error(err);
      if (eventsEl) eventsEl.innerHTML = '<p class="empty-state">Upcoming appearances could not be loaded.</p>';
      if (mapEl) mapEl.innerHTML = '<p class="empty-state">Talk map could not be loaded.</p>';
    }
  }

  function syncSpeakingColumnHeights() {
    const overview = document.querySelector('.speaking-overview');
    const upcomingColumn = document.querySelector('.speaking-upcoming');
    if (!overview || !upcomingColumn) return;

    const desktop = window.matchMedia('(min-width: 1051px)');
    const sync = () => {
      if (!desktop.matches) {
        upcomingColumn.style.height = '';
        return;
      }
      upcomingColumn.style.height = `${Math.ceil(overview.getBoundingClientRect().height)}px`;
    };

    sync();
    window.addEventListener('resize', sync, {passive: true});
    desktop.addEventListener?.('change', sync);
    if ('ResizeObserver' in window) new ResizeObserver(sync).observe(overview);
  }

  function enablePublicationBrowser() {
    const list = document.getElementById('all-publications');
    if (!list) return;

    const search = document.getElementById('pub-search');
    const count = document.getElementById('pub-count');
    const filters = document.getElementById('topic-filters');
    const items = Array.from(list.querySelectorAll('.pub-item'));
    const filterEls = Array.from(filters?.querySelectorAll('[data-topic]') || []);
    const availableTopics = new Set(filterEls.map(el => el.dataset.topic));
    const searchText = new Map(items.map(item => [item, item.textContent.toLowerCase()]));

    function currentTopic() {
      const requested = new URLSearchParams(location.search).get('topic') || 'all';
      return availableTopics.has(requested) ? requested : 'all';
    }

    let activeTopic = currentTopic();

    function render() {
      const q = (search?.value || '').trim().toLowerCase();
      let shown = 0;

      items.forEach(item => {
        const tags = (item.dataset.tags || '').split(',').map(x => x.trim()).filter(Boolean);
        const topicOK = activeTopic === 'all' || tags.includes(activeTopic);
        const textOK = !q || searchText.get(item).includes(q);
        const visible = topicOK && textOK;

        item.hidden = !visible;
        item.style.display = visible ? '' : 'none';
        item.setAttribute('aria-hidden', visible ? 'false' : 'true');
        if (visible) shown += 1;
      });

      if (count) count.textContent = `${shown} publication${shown === 1 ? '' : 's'}`;
      filterEls.forEach(el => {
        const isActive = el.dataset.topic === activeTopic;
        el.classList.toggle('active', isActive);
        el.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        if (isActive) el.setAttribute('aria-current', 'true');
        else el.removeAttribute('aria-current');
      });
    }

    filters?.addEventListener('click', e => {
      const el = e.target.closest('[data-topic]');
      if (!el) return;
      e.preventDefault();
      activeTopic = el.dataset.topic || 'all';
      const u = new URL(location.href);
      if (activeTopic === 'all') u.searchParams.delete('topic');
      else u.searchParams.set('topic', activeTopic);
      history.pushState({topic: activeTopic}, '', u);
      render();
      list.scrollIntoView({block: 'start', behavior: 'smooth'});
    });

    let searchFrame = 0;
    search?.addEventListener('input', () => {
      if (searchFrame) cancelAnimationFrame(searchFrame);
      searchFrame = requestAnimationFrame(() => { searchFrame = 0; render(); });
    });
    window.addEventListener('popstate', () => {
      activeTopic = currentTopic();
      render();
    });

    render();
    window.florencePublicationFilter = { render, setTopic: (topic) => { activeTopic = availableTopics.has(topic) ? topic : 'all'; render(); } };
  }


  function organizeTimedEditorships() {
    const current = document.getElementById('current-editorships');
    const prior = document.getElementById('prior-editorships');
    const priorBlock = document.getElementById('prior-editorships-block');
    if (!current || !prior) return;

    const roles = Array.from(document.querySelectorAll('[data-editorial-role]'));
    if (!roles.length) return;

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const currentRoles = [];
    const priorRoles = [];

    roles.forEach(role => {
      const status = role.querySelector('.editorial-status');
      if (role.dataset.end) {
        const end = new Date(`${role.dataset.end}T23:59:59`);
        const isPrior = end < today;
        const display = role.dataset.endDisplay || role.dataset.end;
        if (status) status.textContent = `${isPrior ? 'ended' : 'through'} ${display}`;
        (isPrior ? priorRoles : currentRoles).push(role);
      } else if (role.dataset.start) {
        const start = new Date(`${role.dataset.start}T00:00:00`);
        const isUpcoming = start > today;
        const display = role.dataset.startDisplay || role.dataset.start;
        if (status) status.textContent = isUpcoming ? `starting ${display}` : `${display}–present`;
        currentRoles.push(role);
      } else {
        currentRoles.push(role);
      }
    });

    currentRoles
      .sort((a, b) => {
        const aOngoing = !a.dataset.end;
        const bOngoing = !b.dataset.end;
        if (aOngoing !== bOngoing) return aOngoing ? -1 : 1;
        return (a.dataset.end || a.dataset.start || '').localeCompare(b.dataset.end || b.dataset.start || '');
      })
      .forEach(role => current.appendChild(role));
    priorRoles
      .sort((a, b) => (b.dataset.end || '').localeCompare(a.dataset.end || ''))
      .forEach(role => prior.appendChild(role));

    current.hidden = current.children.length === 0;
    if (priorBlock) priorBlock.hidden = prior.children.length === 0;
  }

  organizeTimedEditorships();
  renderHomepageEvents();
  syncSpeakingColumnHeights();
  enablePublicationBrowser();
})();
