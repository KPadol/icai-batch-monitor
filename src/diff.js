export function detectBatchEvents({
  batchesByTarget,
  cityWatches,
  batchPins,
  snapshotsMap,
  nowIso,
}) {
  const eventsByKey = new Map();
  const snapshotUpdates = [];
  const pinUpdates = [];
  const seededWatchIds = [];

  // Index active watches by target key: `${regionId}:${pouId}:${courseId}` -> array of watches
  const watchesByTarget = new Map();
  for (const w of cityWatches) {
    if (!w.active) continue;
    const key = `${w.region_id}:${w.pou_id}:${w.course_id}`;
    if (!watchesByTarget.has(key)) watchesByTarget.set(key, []);
    watchesByTarget.get(key).push(w);
  }

  // Index pins by batch_no -> array of per-profile pins
  const pinsByBatchNo = new Map();
  for (const p of batchPins) {
    if (!pinsByBatchNo.has(p.batch_no)) pinsByBatchNo.set(p.batch_no, []);
    pinsByBatchNo.get(p.batch_no).push(p);
  }

  function recordEvent(ev, profileId) {
    const k = `${ev.eventType}::${ev.batchNo}::${ev.prevSeats ?? ''}::${ev.newSeats}`;
    if (!eventsByKey.has(k)) {
      eventsByKey.set(k, { ...ev, matchedProfileIds: new Set() });
    }
    if (profileId) {
      eventsByKey.get(k).matchedProfileIds.add(profileId);
    }
  }

  for (const entry of batchesByTarget) {
    const { regionId, pouId, courseId, courseName, batches } = entry;
    const exactWatches = watchesByTarget.get(`${regionId}:${pouId}:${courseId}`) || [];
    const allWatches = watchesByTarget.get(`${regionId}:${pouId}:ALL`) || [];
    const coveringWatches = [...exactWatches, ...allWatches];

    for (const w of coveringWatches) {
      if (!w.seeded) seededWatchIds.push(w.id);
    }

    for (const batch of batches) {
      const existingSnap = snapshotsMap.get(batch.batchNo);

      if (!existingSnap) {
        snapshotUpdates.push({
          ...batch,
          regionId,
          pouId,
          courseId,
          firstSeenAt: nowIso,
          updatedAt: nowIso,
        });
        snapshotsMap.set(batch.batchNo, {
          batch_no: batch.batchNo,
          available_seats: batch.availableSeats,
          first_seen_at: nowIso,
        });

        for (const w of coveringWatches) {
          if (!w.seeded) continue;
          recordEvent(
            {
              eventType: 'NEW_BATCH',
              batchNo: batch.batchNo,
              regionId,
              pouId,
              pouName: batch.pouName,
              courseId,
              courseName: batch.courseName || courseName,
              prevSeats: null,
              newSeats: batch.availableSeats,
              fromDate: batch.fromDate,
              toDate: batch.toDate,
              batchTime: batch.batchTime,
              openFor: batch.openFor,
              createdAt: nowIso,
            },
            w.profile_id || 'admin',
          );
        }
      } else if (existingSnap.available_seats !== batch.availableSeats) {
        snapshotUpdates.push({
          ...batch,
          regionId,
          pouId,
          courseId,
          firstSeenAt: existingSnap.first_seen_at || nowIso,
          updatedAt: nowIso,
        });
        existingSnap.available_seats = batch.availableSeats;
      }

      const matchingPins = pinsByBatchNo.get(batch.batchNo) || [];
      for (const pin of matchingPins) {
        const prevSeats = Number(pin.last_seats ?? 0);
        const newSeats = Number(batch.availableSeats ?? 0);
        if (prevSeats !== newSeats) {
          let eventType = null;
          if (prevSeats === 0 && newSeats > 0 && pin.alert_on_reopen) {
            eventType = 'SEAT_REOPENED';
          } else if (prevSeats > 0 && newSeats === 0 && pin.alert_on_any_change) {
            eventType = 'BATCH_FULL';
          } else if (pin.alert_on_any_change) {
            eventType = 'SEAT_CHANGE';
          }

          if (eventType) {
            recordEvent(
              {
                eventType,
                batchNo: batch.batchNo,
                regionId,
                pouId,
                pouName: batch.pouName || pin.pou_name,
                courseId,
                courseName: batch.courseName || pin.course_name || courseName,
                prevSeats,
                newSeats,
                fromDate: batch.fromDate || pin.from_date,
                toDate: batch.toDate || pin.to_date,
                batchTime: batch.batchTime || pin.batch_time,
                openFor: batch.openFor || pin.open_for,
                createdAt: nowIso,
              },
              pin.profile_id || 'admin',
            );
          }

          pinUpdates.push({
            id: pin.id,
            batchNo: pin.batchNo,
            lastSeats: newSeats,
            updatedAt: nowIso,
          });
          pin.last_seats = newSeats;
        }
      }
    }
  }

  const events = Array.from(eventsByKey.values()).map((ev) => ({
    ...ev,
    matchedProfileIds: Array.from(ev.matchedProfileIds),
  }));

  return {
    events,
    snapshotUpdates,
    pinUpdates,
    seededWatchIds: Array.from(new Set(seededWatchIds)),
  };
}

export function detectSpomEvents({
  centresByCity,
  spomWatches,
  spomSnapshotsMap,
  nowIso,
}) {
  const eventsByKey = new Map();
  const snapshotUpdates = [];
  const seededWatchIds = [];

  // Index active watches by `${cityId}:${centreId}` (centreId may be 'ALL' or specific numeric id)
  const watchesByTarget = new Map();
  for (const w of spomWatches) {
    if (!w.active) continue;
    const key = `${w.city_id}:${w.centre_id}`;
    if (!watchesByTarget.has(key)) watchesByTarget.set(key, []);
    watchesByTarget.get(key).push(w);
  }

  function recordEvent(ev, profileId) {
    const k = `${ev.eventType}::${ev.centreId}::${ev.examDate}::${ev.prevSeats ?? ''}::${ev.newSeats}`;
    if (!eventsByKey.has(k)) {
      eventsByKey.set(k, { ...ev, matchedProfileIds: new Set() });
    }
    if (profileId) {
      eventsByKey.get(k).matchedProfileIds.add(profileId);
    }
  }

  for (const entry of centresByCity) {
    const { countryId, stateId, stateName, cityId, cityName, centres } = entry;
    const cityAllWatches = watchesByTarget.get(`${cityId}:ALL`) || [];

    for (const w of cityAllWatches) {
      if (!w.seeded) seededWatchIds.push(w.id);
    }

    for (const centre of centres) {
      const exactWatches = watchesByTarget.get(`${cityId}:${centre.centreId}`) || [];
      for (const w of exactWatches) {
        if (!w.seeded) seededWatchIds.push(w.id);
      }

      const coveringWatches = [...exactWatches, ...cityAllWatches];
      if (!coveringWatches.length) continue;

      for (const d of centre.dates || []) {
        const snapKey = `${centre.centreId}::${d.date}`;
        const existingSnap = spomSnapshotsMap.get(snapKey);

        if (!existingSnap) {
          snapshotUpdates.push({
            snapKey,
            countryId: countryId || '1',
            stateId: stateId || '',
            cityId: String(cityId),
            cityName: cityName || '',
            centreId: String(centre.centreId),
            centreName: centre.centreName || '',
            address: centre.address || '',
            examDate: d.date,
            totalSeats: Number(d.totalSeats ?? 0),
            slotCount: Number(d.slotCount ?? 0),
            openSlotCount: Number(d.openSlotCount ?? 0),
            firstSeenAt: nowIso,
            updatedAt: nowIso,
          });
          spomSnapshotsMap.set(snapKey, {
            snap_key: snapKey,
            total_seats: Number(d.totalSeats ?? 0),
            slot_count: Number(d.slotCount ?? 0),
            open_slot_count: Number(d.openSlotCount ?? 0),
            first_seen_at: nowIso,
          });

          for (const w of coveringWatches) {
            if (!w.seeded) continue;
            recordEvent(
              {
                source: 'SPOM',
                eventType: 'SPOM_NEW_SLOT',
                batchNo: `SPOM-${centre.centreId}-${d.date}`,
                countryId: countryId || '1',
                stateId: stateId || '',
                stateName: stateName || '',
                cityId: String(cityId),
                cityName: cityName || '',
                centreId: String(centre.centreId),
                centreName: centre.centreName || '',
                address: centre.address || '',
                examDate: d.date,
                prevSeats: null,
                newSeats: Number(d.totalSeats ?? 0),
                slotCount: Number(d.slotCount ?? 0),
                openSlotCount: Number(d.openSlotCount ?? 0),
                createdAt: nowIso,
              },
              w.profile_id || 'admin',
            );
          }
          continue;
        }

        const prevSeats = Number(existingSnap.total_seats ?? 0);
        const newSeats = Number(d.totalSeats ?? 0);
        const changedSeats = prevSeats !== newSeats;
        const changedCounts =
          Number(existingSnap.slot_count ?? 0) !== Number(d.slotCount ?? 0) ||
          Number(existingSnap.open_slot_count ?? 0) !== Number(d.openSlotCount ?? 0);

        if (changedSeats || changedCounts) {
          snapshotUpdates.push({
            snapKey,
            countryId: countryId || '1',
            stateId: stateId || '',
            cityId: String(cityId),
            cityName: cityName || '',
            centreId: String(centre.centreId),
            centreName: centre.centreName || '',
            address: centre.address || '',
            examDate: d.date,
            totalSeats: newSeats,
            slotCount: Number(d.slotCount ?? 0),
            openSlotCount: Number(d.openSlotCount ?? 0),
            firstSeenAt: existingSnap.first_seen_at || nowIso,
            updatedAt: nowIso,
          });
          existingSnap.total_seats = newSeats;
          existingSnap.slot_count = Number(d.slotCount ?? 0);
          existingSnap.open_slot_count = Number(d.openSlotCount ?? 0);
        }

        if (changedSeats) {
          let eventType = 'SPOM_SEAT_CHANGE';
          if (prevSeats === 0 && newSeats > 0) {
            eventType = 'SPOM_SEAT_REOPENED';
          } else if (prevSeats > 0 && newSeats === 0) {
            eventType = 'SPOM_FULL';
          }

          for (const w of coveringWatches) {
            if (!w.seeded) continue;
            recordEvent(
              {
                source: 'SPOM',
                eventType,
                batchNo: `SPOM-${centre.centreId}-${d.date}`,
                countryId: countryId || '1',
                stateId: stateId || '',
                stateName: stateName || '',
                cityId: String(cityId),
                cityName: cityName || '',
                centreId: String(centre.centreId),
                centreName: centre.centreName || '',
                address: centre.address || '',
                examDate: d.date,
                prevSeats,
                newSeats,
                slotCount: Number(d.slotCount ?? 0),
                openSlotCount: Number(d.openSlotCount ?? 0),
                createdAt: nowIso,
              },
              w.profile_id || 'admin',
            );
          }
        }
      }
    }
  }

  const events = Array.from(eventsByKey.values()).map((ev) => ({
    ...ev,
    matchedProfileIds: Array.from(ev.matchedProfileIds),
  }));

  return {
    events,
    snapshotUpdates,
    seededWatchIds: Array.from(new Set(seededWatchIds)),
  };
}
