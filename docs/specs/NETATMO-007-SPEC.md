# NETATMO-007 — Thermostat room temperature as a calibration source

Status: Approved

Approved by the user on 2026-12-11 with “approve” after confirming the Energy API is the thermostat source.

## Purpose

Use the measured temperature reported for the Netatmo room containing a movable thermostat as the calibration reference for a different heating room. The thermostat is assigned to `Other` in Netatmo and is physically in the dressing room. The immediate mapping uses `Other` to calibrate `Dressing Room`.

## Configuration

Keep the existing JSON configuration file and its `mappings` array. The existing entry shape contains `sourceDeviceName`, `targetHomeName`, and `targetRoomName`. Add a second shape that uses `sourceRoomName` in place of `sourceDeviceName`:

```json
{
  "mappings": [
    {
      "sourceRoomName": "Other",
      "targetHomeName": "Example Home",
      "targetRoomName": "Dressing Room"
    }
  ]
}
```

Use the exact configured Netatmo home and room names. Resolve the source room inside `targetHomeName`. Each entry must supply exactly one source field. Apply existing nonblank string, strict key, and duplicate target validation to both shapes, including duplicates across shapes. Reject a room-source entry that names its own target as the source. If Dressing Room already has a Home Coach mapping, replace that entry. Both source types may coexist for distinct targets.

Configuration is read at startup. When the thermostat moves, the operator changes the destination in the same JSON file and restarts the service after the thermostat settles and Netatmo reports a fresh sample taken at the new location. The service uses the configured destination until changed. It has no physical location input.

## Reading and calibration

- Resolve source and target by exact, unique room name in the configured home. Use the resolved room identifiers for Netatmo calls. Missing, ambiguous, or explicitly unreachable source rooms prevent that mapping from writing. The configured source is the ambient reading for the thermostat's assigned room. The operator chooses a room whose measured temperature represents the movable thermostat.
- Use the newest timestamped ambient temperature sample from the Netatmo Energy room measurement history, at native resolution. Apply the existing source age and future-clock rules, including the recheck before calibration writes. Skip missing, invalid, stale, or future-dated samples under those rules. Server response time, setpoint timestamps, and a device's last contact time do not establish sample age. An untimestamped room status cannot substitute for the sample.
- Use the existing target room status reading and the same True Temperature write path, correction rounding, tolerance, correction cap, duplicate-write guard, state handling, and dry-run behavior as Home Coach mappings. Netatmo's adjustment applies at room level. Setpoints, schedules, heating modes, and valve pairing are outside scope.
- A room source has no Home Coach read dependency. Skip Home Coach discovery in room-only cycles. In mixed cycles, a non-rate-limit Home Coach discovery failure affects Home Coach mappings only. A source read failure for one room mapping leaves other mappings eligible. Preserve global abort and rate-limit handling and shared home discovery failure behavior. Emit a per-mapping outcome that identifies the source room and destination without exposing credentials.

The repository already uses Energy home discovery and room status for targets. For source history, the public [Netatmo Energy API reference](https://dev.netatmo.com/apidocumentation/energy) and [Energy API integration reference](https://flows.nodered.org/node/node-red-contrib-netatmo-energy) identify the API family and room measurement endpoint. Account access, payload shape, sample freshness, and the behavior of the physical thermostat remain to be verified with separately authorized read-only provider evidence before enabling live writes. Missing fresh data results in a skip.

## Predecessor behavior

- [NETATMO-001 SPEC](NETATMO-001-SPEC.md) and [PLAN](NETATMO-001-PLAN.md) established Home Coach sources, exact name mapping, room-level calibration, and the business-only test boundary. This change adds the second source shape and conditional discovery.
- [NETATMO-005 SPEC](NETATMO-005-SPEC.md) and [PLAN](NETATMO-005-PLAN.md) govern correction caps and duplicate-write protection. [NETATMO-006 SPEC](NETATMO-006-SPEC.md) and [PLAN](NETATMO-006-PLAN.md) govern writable calibration state. The same policies apply to thermostat-sourced corrections.

## Acceptance and documentation

1. A fresh ambient reading for `Other` yields the existing calibration decision for `Dressing Room` and uses only the target room ID for any write. The source temperature comes from the timestamped ambient sample and the comparison temperature comes from the target status.
2. Missing, ambiguous, unreachable or unusable sources leave the mapped target unwritten. Stale and future samples exercise the existing time policy. Dry-run provides the decision and performs no write.
3. Legacy Home Coach entries behave as before. Mixed entries can run together for distinct targets, with source failures isolated as specified. Invalid or duplicate entries fail at startup under the existing rules. Review the configuration contract statically under the repository's business-only test policy.
4. Domain and application business tests use injected gateway data and a fake clock. Run the documented `npm ci`, `npm run check`, `npm test`, and `npm run build` checks during implementation. Live provider and physical evidence require separate authorization.
5. Update the example JSON and operations guide with both entry shapes, exact name matching, restart instructions, and the relocation and sample freshness requirements. Use placeholder home names and leave private configuration outside the deliverable.
