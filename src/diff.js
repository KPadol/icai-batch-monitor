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
